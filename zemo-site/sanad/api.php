<?php
/**
 * Sanad – Zemo-Services
 * Palvelinpuolen välityspalvelin Claude-tekoälylle.
 *
 * Selain lähettää keskustelun tänne; tämä tiedosto lisää API-avaimen
 * (jota ei koskaan näytetä selaimelle), kutsuu Clauden Messages API:a
 * Anthropicin virallisella PHP-kirjastolla ja palauttaa vastauksen.
 * Työkalut (sähköposti, laskut, kalenteri, WhatsApp) suoritetaan selaimessa.
 */

declare(strict_types=1);

use Anthropic\Client;
use Anthropic\Core\Exceptions\APIConnectionException;
use Anthropic\Core\Exceptions\APIStatusException;
use GuzzleHttp\Client as GuzzleClient;

require __DIR__ . '/lib.php';
json_headers();
require_vendor();

$config = sanad_config();
if (is_placeholder($config['anthropic_api_key'] ?? null)) {
    fail(503, 'not_configured', 'Sanad API ei ole vielä käytössä: lisää API-avain asetustiedostoon.');
}
$model = (string) ($config['model'] ?? 'claude-opus-5-5');
$effort = (string) ($config['effort'] ?? 'medium');

// ---------- tilan tarkistus (GET) ----------
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    out(200, ['ok' => true, 'model' => $model, 'needs_code' => (string) ($config['access_code'] ?? '') !== '']);
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    fail(405, 'method_not_allowed', 'Vain POST.');
}
require_same_origin();
require_access_code($config);
rate_limit('claude', (int) ($config['max_requests_per_hour'] ?? 150));

// ---------- pyynnön luku ja tarkistus ----------
$raw = file_get_contents('php://input');
if ($raw === false || strlen($raw) > 600_000) {
    fail(413, 'too_large', 'Pyyntö on liian suuri.');
}
// Luetaan olioina, jotta tyhjä {} pysyy {}:nä eikä muutu []:ksi.
$in = json_decode($raw);
if (!$in instanceof stdClass || !isset($in->messages) || !is_array($in->messages) || $in->messages === []) {
    fail(400, 'invalid_request', 'messages puuttuu.');
}
if (count($in->messages) > 80) {
    fail(400, 'invalid_request', 'Keskustelu on liian pitkä. Aloita uusi keskustelu.');
}
$messages = [];
foreach ($in->messages as $m) {
    if (!$m instanceof stdClass || !in_array($m->role ?? '', ['user', 'assistant'], true)
        || !(is_string($m->content ?? null) || is_array($m->content ?? null))) {
        fail(400, 'invalid_request', 'Virheellinen viesti.');
    }
    $messages[] = (object) ['role' => $m->role, 'content' => $m->content];
}
$tools = [];
foreach (array_slice(is_array($in->tools ?? null) ? $in->tools : [], 0, 30) as $t) {
    if (!$t instanceof stdClass || !is_string($t->name ?? null) || !is_string($t->description ?? null)) {
        continue;
    }
    $tools[] = (object) [
        'name' => $t->name,
        'description' => $t->description,
        'input_schema' => $t->input_schema ?? (object) ['type' => 'object', 'properties' => new stdClass()],
    ];
}
$system = isset($in->system) && is_string($in->system) ? mb_substr($in->system, 0, 30000) : '';

// ---------- Claude-kutsu ----------
@set_time_limit(200);
$client = new Client(
    apiKey: (string) $config['anthropic_api_key'],
    requestOptions: [
        'transporter' => new GuzzleClient(['timeout' => 170.0]),
        'maxRetries' => 2,
    ],
);

$body = (object) [
    'model' => $model,
    'max_tokens' => 16000,
    'output_config' => (object) ['effort' => $effort],
    'messages' => $messages,
    // Jos malli kieltäytyy, palvelin kokeilee automaattisesti varamallia.
    'fallbacks' => 'default',
];
if ($system !== '') {
    $body->system = $system;
}
if ($tools !== []) {
    $body->tools = $tools;
}

try {
    // Selaimen viestit ovat jo API:n muodossa, joten ne lähetetään sellaisinaan
    // (SDK hoitaa avaimen, uudelleenyritykset ja virheet).
    $response = $client->request(
        method: 'post',
        path: 'v1/messages',
        headers: ['anthropic-beta' => 'server-side-fallback-2026-07-01'],
        body: $body,
    );
    http_response_code($response->getStatusCode());
    echo (string) $response->getBody(); // API:n oma JSON selaimelle
} catch (APIStatusException $e) {
    $status = $e->status ?? 502;
    fail($status >= 400 ? $status : 502, $e->getType() ?? 'api_error', $e->getAPIMessage() ?? 'Claude API -virhe.');
} catch (APIConnectionException $e) {
    fail(504, 'connection_error', 'Yhteys Claudeen epäonnistui. Yritä uudelleen.');
} catch (Throwable $e) {
    error_log('Sanad api.php: ' . $e->getMessage());
    fail(500, 'server_error', 'Palvelinvirhe.');
}
