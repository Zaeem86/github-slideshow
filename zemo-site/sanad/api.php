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

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex, nofollow');

function out(int $status, array $data): never
{
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function fail(int $status, string $type, string $message): never
{
    out($status, ['type' => 'error', 'error' => ['type' => $type, 'message' => $message]]);
}

// ---------- kirjasto ----------
if (!is_file(__DIR__ . '/vendor/autoload.php')) {
    fail(503, 'not_installed', 'vendor-kansio puuttuu: lataa koko sanad-kansio palvelimelle.');
}
require __DIR__ . '/vendor/autoload.php';

// ---------- asetukset ----------
// Ensisijaisesti julkisen kansion ulkopuolelta (turvallisin), muuten tästä kansiosta.
$configPaths = [
    dirname(__DIR__, 2) . '/sanad-config.php',
    __DIR__ . '/config.php',
];
$config = null;
foreach ($configPaths as $p) {
    if (is_file($p)) {
        $config = require $p;
        break;
    }
}
if (!is_array($config) || empty($config['anthropic_api_key']) || str_contains((string) $config['anthropic_api_key'], 'XXXX')) {
    fail(503, 'not_configured', 'Sanad API ei ole vielä käytössä: lisää API-avain tiedostoon config.php.');
}
$model = (string) ($config['model'] ?? 'claude-opus-5-5');
$effort = (string) ($config['effort'] ?? 'medium');
$accessCode = (string) ($config['access_code'] ?? '');
$perHour = (int) ($config['max_requests_per_hour'] ?? 150);

// ---------- tilan tarkistus (GET) ----------
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    out(200, ['ok' => true, 'model' => $model, 'needs_code' => $accessCode !== '']);
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    fail(405, 'method_not_allowed', 'Vain POST.');
}

// ---------- sama alkuperä ----------
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($origin !== '') {
    $o = parse_url($origin);
    $originHost = isset($o['host']) ? $o['host'] . (isset($o['port']) ? ':' . $o['port'] : '') : '';
    if ($originHost === '' || strcasecmp($originHost, (string) ($_SERVER['HTTP_HOST'] ?? '')) !== 0) {
        fail(403, 'forbidden', 'Väärä alkuperä.');
    }
}

// ---------- käyttökoodi ----------
if ($accessCode !== '') {
    $given = (string) ($_SERVER['HTTP_X_SANAD_KEY'] ?? '');
    if (!hash_equals($accessCode, $given)) {
        fail(401, 'unauthorized', 'Väärä tai puuttuva käyttökoodi.');
    }
}

// ---------- yksinkertainen nopeusrajoitus (IP / tunti) ----------
$ip = $_SERVER['REMOTE_ADDR'] ?? 'x';
$rlFile = sys_get_temp_dir() . '/sanad_rl_' . hash('sha256', $ip . __DIR__);
$now = time();
$hits = [];
if (is_file($rlFile)) {
    $hits = array_values(array_filter(
        json_decode((string) file_get_contents($rlFile), true) ?: [],
        fn ($t) => is_int($t) && $t > $now - 3600,
    ));
}
if (count($hits) >= $perHour) {
    header('Retry-After: 600');
    fail(429, 'rate_limited', 'Liikaa pyyntöjä. Yritä hetken päästä uudelleen.');
}
$hits[] = $now;
@file_put_contents($rlFile, json_encode($hits), LOCK_EX);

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
