<?php
/**
 * Sanad – WhatsApp sovellukselle.
 *   GET  wa.php?status=1   onko WhatsApp käytössä (ei vaadi käyttökoodia)
 *   GET  wa.php            keskustelut (vaatii käyttökoodin)
 *   POST wa.php {to, text} lähettää viestin WhatsApp Cloud API:n kautta
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
json_headers();

$config = sanad_config();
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
    out(200, ['ok' => true, 'now' => time(), 'threads' => $threads]);
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    fail(405, 'method_not_allowed', 'Vain GET tai POST.');
}

// ---------- viestin lähetys ----------
$in = json_decode((string) file_get_contents('php://input'), true);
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

require_vendor();
$http = new GuzzleHttp\Client(['timeout' => 20.0, 'http_errors' => false]);
try {
    $res = $http->post(
        $wa['graph_base'] . '/' . rawurlencode($wa['graph_version']) . '/' . rawurlencode($wa['phone_number_id']) . '/messages',
        [
            'headers' => ['Authorization' => 'Bearer ' . $wa['token']],
            'json' => [
                'messaging_product' => 'whatsapp',
                'recipient_type' => 'individual',
                'to' => $to,
                'type' => 'text',
                'text' => ['preview_url' => false, 'body' => $text],
            ],
        ],
    );
} catch (Throwable $e) {
    error_log('Sanad wa.php: ' . $e->getMessage());
    fail(504, 'connection_error', 'Yhteys WhatsAppiin epäonnistui.');
}

$body = json_decode((string) $res->getBody(), true);
if ($res->getStatusCode() >= 400 || !isset($body['messages'][0]['id'])) {
    $err = $body['error'] ?? [];
    $code = (int) ($err['code'] ?? 0);
    error_log('Sanad wa.php: WhatsApp error ' . $code . ' ' . ($err['message'] ?? ''));
    if ($code === 131047) {
        fail(409, 'window_closed', 'Asiakas ei ole kirjoittanut 24 tuntiin. WhatsApp sallii silloin vain hyväksytyn viestipohjan.');
    }
    if ($code === 190) {
        fail(502, 'token_invalid', 'WhatsApp-avain (token) on vanhentunut tai virheellinen.');
    }
    $detail = (string) ($err['error_data']['details'] ?? $err['message'] ?? 'tuntematon virhe');
    fail(502, 'whatsapp_error', 'WhatsApp hylkäsi viestin: ' . $detail);
}

$msg = ['id' => (string) $body['messages'][0]['id'], 'me' => true, 'text' => $text, 'ts' => time(), 'status' => 'sent'];
wa_store(fn (array $d): array => wa_add_message($d, $to, null, $msg));
out(200, ['ok' => true, 'thread_id' => $to, 'message' => $msg]);
