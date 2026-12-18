<?php
/**
 * Sanad – yhteiset apufunktiot (api.php, wa.php, webhook.php).
 * Tätä tiedostoa ei avata suoraan selaimesta.
 */

declare(strict_types=1);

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
function sanad_config(): array
{
    static $config = null;
    if ($config !== null) {
        return $config;
    }
    foreach ([dirname(__DIR__, 2) . '/sanad-config.php', __DIR__ . '/config.php'] as $p) {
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
        fail(503, 'not_installed', 'vendor-kansio puuttuu: lataa koko sanad-kansio palvelimelle.');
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
    if ($code !== '' && !hash_equals($code, (string) ($_SERVER['HTTP_X_SANAD_KEY'] ?? ''))) {
        fail(401, 'unauthorized', 'Väärä tai puuttuva käyttökoodi.');
    }
}

/** Yksinkertainen nopeusrajoitus: pyyntöjä tunnissa per IP ja per käyttötarkoitus. */
function rate_limit(string $bucket, int $perHour): void
{
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'x';
    $file = sys_get_temp_dir() . '/sanad_rl_' . hash('sha256', $bucket . $ip . __DIR__);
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
    $outside = dirname(__DIR__, 2) . '/sanad-data';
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
    $t = $data['threads'][$waId] ?? ['id' => $waId, 'name' => null, 'phone' => '+' . $waId, 'last_in' => null, 'msgs' => []];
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
