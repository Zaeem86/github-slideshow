<?php
/**
 * Opas – WhatsApp sovellukselle.
 *   GET  wa.php?status=1   onko WhatsApp käytössä (ei vaadi käyttökoodia)
 *   GET  wa.php            keskustelut (vaatii käyttökoodin)
 *   POST wa.php {to, text} lähettää viestin WhatsApp Cloud API:n kautta
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
json_headers();

$config = opas_config();
$wa = wa_config($config);

if ($_SERVER['REQUEST_METHOD'] === 'GET' && isset($_GET['status'])) {
    out(200, ['ok' => true, 'configured' => $wa !== null, 'needs_code' => (string) ($config['access_code'] ?? '') !== '']);
}
if ($wa === null) {
    fail(503, 'not_configured', 'WhatsApp-asetukset puuttuvat asetustiedostosta.');
}
require_same_origin();
require_access_code($config);
rate_limit('whatsapp', 1200); // sovellus hakee viestit n. 15 s välein

const WINDOW = 24 * 3600; // WhatsAppin 24 tunnin asiakaspalveluikkuna

// ---------- keskustelut ----------
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $data = wa_store(fn (array $d): array => $d);
    $threads = array_values($data['threads']);
    usort($threads, fn ($a, $b) => ($b['updated'] ?? 0) <=> ($a['updated'] ?? 0));
    $threads = array_slice($threads, 0, 60);
    foreach ($threads as &$t) {
        $t['msgs'] = array_slice($t['msgs'], -60);
        $t['window_open'] = isset($t['last_in']) && time() - (int) $t['last_in'] < WINDOW;
    }
    unset($t);
    out(200, ['ok' => true, 'now' => time(), 'auto_reply' => (bool) (profile_load()['auto_reply'] ?? false), 'threads' => $threads]);
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    fail(405, 'method_not_allowed', 'Vain GET tai POST.');
}

// ---------- viestin lähetys ----------
$in = json_decode((string) file_get_contents('php://input'), true);

// Yrityksen tiedot ja automaattivastausten asetus sovelluksesta
if (($in['action'] ?? '') === 'profile') {
    $p = is_array($in['profile'] ?? null) ? $in['profile'] : [];
    $str = fn ($v, int $n = 4000): string => mb_substr(is_string($v) ? $v : '', 0, $n);
    $old = profile_load();
    $new = [
        'auto_reply' => array_key_exists('auto_reply', $p) ? (bool) $p['auto_reply'] : (bool) ($old['auto_reply'] ?? false),
        'name' => $str($p['name'] ?? $old['name'] ?? '', 200),
        'type' => $str($p['type'] ?? $old['type'] ?? '', 300),
        'owner' => $str($p['owner'] ?? $old['owner'] ?? '', 100),
        'hours' => $str($p['hours'] ?? $old['hours'] ?? '', 500),
        'services' => $str($p['services'] ?? $old['services'] ?? ''),
        'notes' => $str($p['notes'] ?? $old['notes'] ?? ''),
        'tone' => $str($p['tone'] ?? $old['tone'] ?? '', 100),
        'free_slots' => array_slice(array_map(fn ($x) => $str($x, 60), is_array($p['free_slots'] ?? null) ? $p['free_slots'] : ($old['free_slots'] ?? [])), 0, 8),
        'owner_phone' => wa_normalize($str($p['owner_phone'] ?? $old['owner_phone'] ?? '', 40)),
        'updated' => time(),
    ];
    profile_save($new);
    out(200, ['ok' => true, 'auto_reply' => $new['auto_reply']]);
}
$to = wa_normalize((string) ($in['to'] ?? ''));
$text = trim((string) ($in['text'] ?? ''));
if (strlen($to) < 8 || strlen($to) > 15) {
    fail(400, 'bad_number', 'Puhelinnumero on virheellinen.');
}
if ($text === '' || mb_strlen($text) > 4096) {
    fail(400, 'bad_text', 'Viesti on tyhjä tai liian pitkä.');
}

// Vapaamuotoisen viestin saa lähettää vain 24 h sisällä asiakkaan viimeisestä viestistä.
$data = wa_store(fn (array $d): array => $d);
$thread = $data['threads'][$to] ?? null;
if ($thread !== null && (!isset($thread['last_in']) || time() - (int) $thread['last_in'] >= WINDOW)) {
    fail(409, 'window_closed', 'Asiakas ei ole kirjoittanut 24 tuntiin. WhatsApp sallii silloin vain hyväksytyn viestipohjan.');
}

$r = wa_send($wa, $to, $text);
if (!$r['ok']) {
    fail($r['type'] === 'window_closed' ? 409 : 502, $r['type'], $r['message']);
}
$msg = ['id' => $r['id'], 'me' => true, 'text' => $text, 'ts' => time(), 'status' => 'sent'];
wa_store(fn (array $d): array => wa_add_message($d, $to, null, $msg));
out(200, ['ok' => true, 'thread_id' => $to, 'message' => $msg]);
