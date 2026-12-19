<?php
/**
 * Opas – WhatsApp sovellukselle.
 *   GET  wa.php?status=1   onko WhatsApp käytössä (ei vaadi käyttökoodia)
 *   GET  wa.php            keskustelut (vaatii käyttökoodin)
 *   POST wa.php {to, text} lähettää viestin WhatsApp Cloud API:n kautta
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/agent.php';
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
    // Muistutukset ym. myös ilman palvelimen cronia, kun sovellus on auki (enintään 10 min välein)
    try {
        agent_cron($config, $wa, profile_load());
    } catch (Throwable $e) {
        error_log('Opas cron: ' . $e->getMessage());
    }
    $data = wa_store(fn (array $d): array => $d);
    $threads = array_values($data['threads']);
    usort($threads, fn ($a, $b) => ($b['updated'] ?? 0) <=> ($a['updated'] ?? 0));
    $threads = array_slice($threads, 0, 60);
    foreach ($threads as &$t) {
        $t['msgs'] = array_slice($t['msgs'], -60);
        $t['window_open'] = isset($t['last_in']) && time() - (int) $t['last_in'] < WINDOW;
        $t['handoff'] = isset($t['handoff']) && time() - (int) $t['handoff'] < 86400;
        $t['paused'] = $t['handoff'] || (isset($t['owner_ts']) && time() - (int) $t['owner_ts'] < 12 * 3600);
        unset($t['flow'], $t['agent_seen'], $t['auto_claim']);
    }
    unset($t);
    $since = date('Y-m-d', strtotime('-30 days'));
    $bookings = array_values(array_filter($data['bookings'] ?? [], fn ($b) => $b['date'] >= $since));
    out(200, ['ok' => true, 'now' => time(), 'auto_reply' => (bool) (profile_load()['auto_reply'] ?? false), 'threads' => $threads, 'bookings' => $bookings]);
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    fail(405, 'method_not_allowed', 'Vain GET tai POST.');
}

// ---------- viestin lähetys ----------
$in = json_decode((string) file_get_contents('php://input'), true);

// Omistaja antaa keskustelun takaisin Oppaalle
if (($in['action'] ?? '') === 'resume') {
    $id = wa_normalize((string) ($in['thread'] ?? ''));
    wa_store(function (array $d) use ($id): array {
        if (isset($d['threads'][$id])) {
            unset($d['threads'][$id]['handoff'], $d['threads'][$id]['owner_ts']);
        }
        return $d;
    });
    out(200, ['ok' => true]);
}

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
        'services_text' => $str($p['services_text'] ?? $old['services_text'] ?? ''),
        'notes' => $str($p['notes'] ?? $old['notes'] ?? ''),
        'tone' => $str($p['tone'] ?? $old['tone'] ?? '', 100),
        'free_slots' => array_slice(array_map(fn ($x) => $str($x, 60), is_array($p['free_slots'] ?? null) ? $p['free_slots'] : ($old['free_slots'] ?? [])), 0, 8),
        // Ajanvaraus
        'book_services' => array_slice(array_values(array_filter(array_map(fn ($x) => is_array($x) ? [
            'name' => $str($x['name'] ?? '', 60), 'price' => $str($x['price'] ?? '', 40),
            'dur' => max(15, min(600, (int) ($x['dur'] ?? 60))), 'repeat' => max(0, min(24, (int) ($x['repeat'] ?? 0))),
        ] : null, is_array($p['book_services'] ?? null) ? $p['book_services'] : ($old['book_services'] ?? [])), fn ($x) => $x && $x['name'] !== '')), 0, 10),
        'staff' => array_slice(array_values(array_filter(array_map(fn ($x) => $str($x, 40), is_array($p['staff'] ?? null) ? $p['staff'] : ($old['staff'] ?? [])))), 0, 9),
        'days' => array_values(array_unique(array_filter(array_map('intval', is_array($p['days'] ?? null) ? $p['days'] : ($old['days'] ?? [0, 1, 2, 3, 4])), fn ($d) => $d >= 0 && $d <= 6))),
        'open' => $str($p['open'] ?? $old['open'] ?? '08:00', 5),
        'close' => $str($p['close'] ?? $old['close'] ?? '17:00', 5),
        'question' => $str($p['question'] ?? $old['question'] ?? '', 300),
        'payment' => $str($p['payment'] ?? $old['payment'] ?? '', 200),
        'review_url' => preg_match('#^https://#', $str($p['review_url'] ?? $old['review_url'] ?? '', 300)) ? $str($p['review_url'] ?? $old['review_url'] ?? '', 300) : '',
        'busy' => array_slice(array_values(array_filter(array_map(fn ($x) => is_array($x) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($x['date'] ?? '')) ? [
            'date' => (string) $x['date'], 'start' => (int) ($x['start'] ?? 0), 'dur' => (int) ($x['dur'] ?? 60), 'staff' => isset($x['staff']) && $x['staff'] !== '' ? $str($x['staff'], 40) : null,
        ] : null, is_array($p['busy'] ?? null) ? $p['busy'] : ($old['busy'] ?? [])))), 0, 300),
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
wa_store(function (array $d) use ($to, $msg): array {
    $d = wa_add_message($d, $to, null, $msg);
    $d['threads'][$to]['owner_ts'] = time(); // omistaja keskustelee: agentti pitää taukoa 12 h
    unset($d['threads'][$to]['handoff']);
    return $d;
});
out(200, ['ok' => true, 'thread_id' => $to, 'message' => $msg]);
