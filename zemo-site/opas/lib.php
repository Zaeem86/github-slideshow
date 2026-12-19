<?php
/**
 * Opas – yhteiset apufunktiot (api.php, wa.php, webhook.php).
 * Tätä tiedostoa ei avata suoraan selaimesta.
 */

declare(strict_types=1);

date_default_timezone_set('Europe/Helsinki');

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === 'lib.php') {
    http_response_code(404);
    exit;
}

function out(int $status, array $data): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function fail(int $status, string $type, string $message): never
{
    out($status, ['type' => 'error', 'error' => ['type' => $type, 'message' => $message]]);
}

function json_headers(): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    header('X-Robots-Tag: noindex, nofollow');
}

/** Asetukset: ensisijaisesti julkisen kansion ulkopuolelta (turvallisin), muuten tästä kansiosta. */
function opas_config(): array
{
    static $config = null;
    if ($config !== null) {
        return $config;
    }
    foreach ([dirname(__DIR__, 2) . '/opas-config.php', __DIR__ . '/config.php'] as $p) {
        if (is_file($p)) {
            $c = require $p;
            return $config = is_array($c) ? $c : [];
        }
    }
    return $config = [];
}

function is_placeholder(mixed $v): bool
{
    return !is_string($v) || trim($v) === '' || str_contains($v, 'XXXX');
}

function require_vendor(): void
{
    if (!is_file(__DIR__ . '/vendor/autoload.php')) {
        fail(503, 'not_installed', 'vendor-kansio puuttuu: lataa koko opas-kansio palvelimelle.');
    }
    require_once __DIR__ . '/vendor/autoload.php';
}

/** Vain saman sivuston sivut saavat kutsua (selain lähettää Origin-otsakkeen). */
function require_same_origin(): void
{
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin === '') {
        return;
    }
    $o = parse_url($origin);
    $originHost = isset($o['host']) ? $o['host'] . (isset($o['port']) ? ':' . $o['port'] : '') : '';
    if ($originHost === '' || strcasecmp($originHost, (string) ($_SERVER['HTTP_HOST'] ?? '')) !== 0) {
        fail(403, 'forbidden', 'Väärä alkuperä.');
    }
}

function require_access_code(array $config): void
{
    $code = (string) ($config['access_code'] ?? '');
    if ($code !== '' && !hash_equals($code, (string) ($_SERVER['HTTP_X_OPAS_KEY'] ?? ''))) {
        fail(401, 'unauthorized', 'Väärä tai puuttuva käyttökoodi.');
    }
}

/** Yksinkertainen nopeusrajoitus: pyyntöjä tunnissa per IP ja per käyttötarkoitus. */
function rate_limit(string $bucket, int $perHour): void
{
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'x';
    $file = sys_get_temp_dir() . '/opas_rl_' . hash('sha256', $bucket . $ip . __DIR__);
    $now = time();
    $fh = @fopen($file, 'c+');
    if ($fh === false) {
        return;
    }
    flock($fh, LOCK_EX);
    $hits = json_decode((string) stream_get_contents($fh), true);
    $hits = array_values(array_filter(is_array($hits) ? $hits : [], fn ($t) => is_int($t) && $t > $now - 3600));
    $over = count($hits) >= $perHour;
    if (!$over) {
        $hits[] = $now;
        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, json_encode($hits));
    }
    flock($fh, LOCK_UN);
    fclose($fh);
    if ($over) {
        header('Retry-After: 600');
        fail(429, 'rate_limited', 'Liikaa pyyntöjä. Yritä hetken päästä uudelleen.');
    }
}

// ================= WhatsApp =================

/** WhatsApp-asetukset tai null, jos niitä ei ole täytetty. */
function wa_config(array $config): ?array
{
    $w = $config['whatsapp'] ?? null;
    if (!is_array($w) || is_placeholder($w['token'] ?? null) || is_placeholder($w['phone_number_id'] ?? null)
        || is_placeholder($w['app_secret'] ?? null)) {
        return null;
    }
    return [
        'token' => (string) $w['token'],
        'phone_number_id' => (string) $w['phone_number_id'],
        'app_secret' => (string) $w['app_secret'],
        'verify_token' => (string) ($w['verify_token'] ?? ''),
        'graph_version' => (string) ($w['graph_version'] ?? 'v23.0'),
        'graph_base' => rtrim((string) ($w['graph_base'] ?? 'https://graph.facebook.com'), '/'),
    ];
}

/** Viestien tallennuskansio: julkisen kansion ulkopuolelle, jos mahdollista. */
function wa_data_file(): string
{
    $outside = dirname(__DIR__, 2) . '/opas-data';
    if (is_dir($outside) || @mkdir($outside, 0700)) {
        if (is_writable($outside)) {
            return $outside . '/whatsapp.json';
        }
    }
    $inside = __DIR__ . '/data';
    if (!is_dir($inside)) {
        @mkdir($inside, 0700);
    }
    if (!is_file($inside . '/.htaccess')) {
        @file_put_contents($inside . '/.htaccess', "Require all denied\n");
    }
    return $inside . '/whatsapp.json';
}

/**
 * Lukee viestivaraston lukittuna, antaa sen muokattavaksi ja tallentaa.
 * @param callable(array): array $fn
 */
function wa_store(callable $fn): array
{
    $file = wa_data_file();
    $fh = fopen($file, 'c+');
    @chmod($file, 0600);
    if ($fh === false) {
        fail(500, 'storage_error', 'Viestejä ei voi tallentaa (kansion oikeudet).');
    }
    flock($fh, LOCK_EX);
    $data = json_decode((string) stream_get_contents($fh), true);
    if (!is_array($data) || !is_array($data['threads'] ?? null)) {
        $data = ['threads' => []];
    }
    $new = $fn($data);
    if ($new !== $data) {
        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, json_encode($new, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        fflush($fh);
    }
    flock($fh, LOCK_UN);
    fclose($fh);
    return $new;
}

/** Puhelinnumero kansainväliseen muotoon ilman plussaa: 044 123 4567 -> 358441234567. */
function wa_normalize(string $phone): string
{
    $d = preg_replace('/\D+/', '', $phone) ?? '';
    if (str_starts_with($d, '00')) {
        $d = substr($d, 2);
    } elseif (str_starts_with($d, '0')) {
        $d = '358' . substr($d, 1);
    }
    return $d;
}

/** Lisää viestin keskusteluun (ei kaksoiskappaleita, max 300 viestiä). */
function wa_add_message(array $data, string $waId, ?string $name, array $msg): array
{
    $t = $data['threads'][$waId] ?? ['id' => $waId, 'name' => null, 'phone' => ctype_digit($waId) ? '+' . $waId : null, 'last_in' => null, 'msgs' => []];
    if ($name !== null && $name !== '') {
        $t['name'] = $name;
    }
    foreach ($t['msgs'] as $m) {
        if (($m['id'] ?? null) === $msg['id']) {
            return $data;
        }
    }
    $t['msgs'][] = $msg;
    $t['msgs'] = array_slice($t['msgs'], -300);
    if (!$msg['me']) {
        $t['last_in'] = max((int) ($t['last_in'] ?? 0), (int) $msg['ts']);
    }
    $t['updated'] = max((int) ($t['updated'] ?? 0), (int) $msg['ts']);
    $data['threads'][$waId] = $t;
    return $data;
}

/** Lähettää tekstiviestin WhatsApp Cloud API:n kautta. Palauttaa ['ok'=>true,'id'=>..] tai ['ok'=>false,'type'=>..,'message'=>..]. */
function wa_send(array $wa, string $to, string $text): array
{
    return wa_post($wa, $to, ['type' => 'text', 'text' => ['preview_url' => true, 'body' => $text]]);
}

/** Lähettää minkä tahansa viestityypin (text, interactive, template). $message = tyyppikohtainen osa. */
function wa_post(array $wa, string $to, array $message): array
{
    require_vendor();
    $http = new GuzzleHttp\Client(['timeout' => 20.0, 'http_errors' => false]);
    try {
        $res = $http->post(
            $wa['graph_base'] . '/' . rawurlencode($wa['graph_version']) . '/' . rawurlencode($wa['phone_number_id']) . '/messages',
            [
                'headers' => ['Authorization' => 'Bearer ' . $wa['token']],
                'json' => ['messaging_product' => 'whatsapp', 'recipient_type' => 'individual', 'to' => $to] + $message,
            ],
        );
    } catch (Throwable $e) {
        error_log('Opas wa_send: ' . $e->getMessage());
        return ['ok' => false, 'type' => 'connection_error', 'message' => 'Yhteys WhatsAppiin epäonnistui.'];
    }
    $body = json_decode((string) $res->getBody(), true);
    if ($res->getStatusCode() < 400 && isset($body['messages'][0]['id'])) {
        return ['ok' => true, 'id' => (string) $body['messages'][0]['id']];
    }
    $err = $body['error'] ?? [];
    $code = (int) ($err['code'] ?? 0);
    error_log('Opas wa_send: WhatsApp error ' . $code . ' ' . ($err['message'] ?? ''));
    return match ($code) {
        131047 => ['ok' => false, 'type' => 'window_closed', 'message' => 'Asiakas ei ole kirjoittanut 24 tuntiin. WhatsApp sallii silloin vain hyväksytyn viestipohjan.'],
        190 => ['ok' => false, 'type' => 'token_invalid', 'message' => 'WhatsApp-avain (token) on vanhentunut tai virheellinen.'],
        default => ['ok' => false, 'type' => 'whatsapp_error', 'message' => 'WhatsApp hylkäsi viestin: ' . (string) ($err['error_data']['details'] ?? $err['message'] ?? 'tuntematon virhe')],
    };
}

// ================= Yritysprofiili ja automaattivastaukset =================

/** Sovellus tallentaa tänne yrityksen tiedot, jotta Claude voi vastata asiakkaille myös sovelluksen ollessa kiinni. */
function profile_file(): string
{
    return dirname(wa_data_file()) . '/profile.json';
}

function profile_load(): array
{
    $p = is_file(profile_file()) ? json_decode((string) file_get_contents(profile_file()), true) : null;
    return is_array($p) ? $p : ['auto_reply' => false];
}

function profile_save(array $p): void
{
    file_put_contents(profile_file(), json_encode($p, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
    @chmod(profile_file(), 0600);
}

/**
 * Yksi Claude-kutsu ilman työkaluja. Palauttaa vastauksen tekstin tai null (virhe / kieltäytyminen).
 */
function claude_complete(array $config, string $system, string $prompt, string $effort = 'low', int $maxTokens = 4000, ?array $schema = null): ?string
{
    if (is_placeholder($config['anthropic_api_key'] ?? null)) {
        return null;
    }
    require_vendor();
    $client = new Anthropic\Client(
        apiKey: (string) $config['anthropic_api_key'],
        requestOptions: ['transporter' => new GuzzleHttp\Client(['timeout' => 120.0]), 'maxRetries' => 2],
    );
    try {
        $outputConfig = ['effort' => $effort];
        if ($schema !== null) {
            $outputConfig['format'] = ['type' => 'json_schema', 'schema' => $schema]; // vastaus aina tämän JSON-rakenteen mukainen
        }
        $res = $client->request(
            method: 'post',
            path: 'v1/messages',
            headers: ['anthropic-beta' => 'server-side-fallback-2026-07-01'],
            body: (object) [
                'model' => (string) ($config['model'] ?? 'claude-opus-5-5'),
                'max_tokens' => $maxTokens,
                'output_config' => (object) $outputConfig,
                'system' => $system,
                'messages' => [(object) ['role' => 'user', 'content' => $prompt]],
                'fallbacks' => 'default',
            ],
        );
        $body = json_decode((string) $res->getBody(), true);
    } catch (Throwable $e) {
        error_log('Opas claude_complete: ' . $e->getMessage());
        return null;
    }
    if (!is_array($body) || ($body['stop_reason'] ?? '') === 'refusal') {
        return null;
    }
    $text = '';
    foreach ($body['content'] ?? [] as $b) {
        if (($b['type'] ?? '') === 'text') {
            $text .= $b['text'];
        }
    }
    $text = trim($text);
    return $text === '' ? null : $text;
}

/** Vastaa kutsujalle heti (Meta, Twilio) ja jatkaa työtä taustalla. */
function respond_and_continue(string $body = 'OK', string $type = 'text/plain'): void
{
    ignore_user_abort(true);
    @set_time_limit(240);
    http_response_code(200);
    header('Content-Type: ' . $type);
    header('Content-Length: ' . strlen($body));
    header('Connection: close');
    echo $body;
    if (function_exists('fastcgi_finish_request')) {
        fastcgi_finish_request();
    } elseif (function_exists('litespeed_finish_request')) {
        litespeed_finish_request();
    } else {
        while (ob_get_level() > 0) {
            ob_end_flush();
        }
        flush();
    }
}
