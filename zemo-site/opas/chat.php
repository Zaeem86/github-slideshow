<?php
/**
 * Opas – verkkosivun chat asiakkaille (widget.js käyttää tätä).
 *   GET  chat.php?sid=…            keskustelun viestit (uudet vastaukset, myös omistajalta)
 *   POST chat.php {sid?, text}     asiakkaan viesti; agentti vastaa heti
 *   POST chat.php {sid?, reply}    asiakas painoi vaihtoehtoa
 * Julkinen osoite: ei käyttökoodia. Suojana satunnainen istuntotunnus, sallitut
 * sivustot (asetus web_chat.origins) ja pyyntörajat.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/agent.php';
json_headers();

$config = opas_config();
$web = is_array($config['web_chat'] ?? null) ? $config['web_chat'] : [];
if (!($web['enabled'] ?? true)) {
    fail(503, 'disabled', 'Chat ei ole käytössä.');
}

// Sallitut sivustot: tämä palvelin + asetuksen lista (esim. https://www.zemo-services.fi)
$origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
if ($origin !== '') {
    $self = 'https://' . ($_SERVER['HTTP_HOST'] ?? '');
    $allowed = array_merge([$self, 'http://' . ($_SERVER['HTTP_HOST'] ?? '')], array_map('strval', (array) ($web['origins'] ?? [])));
    if (!in_array(rtrim($origin, '/'), array_map(fn ($o) => rtrim($o, '/'), $allowed), true)) {
        fail(403, 'origin', 'Sivustoa ei ole sallittu.');
    }
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Vary: Origin');
    header('Access-Control-Allow-Headers: Content-Type');
    header('Access-Control-Allow-Methods: GET, POST');
}
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}
rate_limit('chat', (int) ($web['requests_per_hour'] ?? 400)); // widget hakee uudet viestit n. 5 s välein, kun chat on auki

$valid = fn ($s): bool => is_string($s) && preg_match('/^[a-f0-9]{32}$/', $s) === 1;

/** Asiakkaalle näytettävät viestit (ei sisäisiä tietoja). */
function chat_out(array $data, string $thread): array
{
    $t = $data['threads'][$thread] ?? ['msgs' => []];
    return array_map(fn ($m) => array_filter([
        'id' => $m['id'], 'me' => !empty($m['me']), 'ai' => !empty($m['ai']), 'text' => $m['text'], 'ts' => $m['ts'],
        'opts' => $m['opts'] ?? null,
    ], fn ($v) => $v !== null), array_slice($t['msgs'], -50));
}

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $sid = $_GET['sid'] ?? '';
    if (!$valid($sid)) {
        out(200, ['ok' => true, 'msgs' => []]);
    }
    $data = wa_store(fn (array $d): array => $d);
    $t = $data['threads']['web:' . $sid] ?? null;
    out(200, ['ok' => true, 'msgs' => chat_out($data, 'web:' . $sid), 'human' => $t !== null && (isset($t['handoff']) || isset($t['owner_ts']))]);
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    fail(405, 'method_not_allowed', 'Vain GET tai POST.');
}

$in = json_decode((string) file_get_contents('php://input'), true);
if (!is_array($in)) {
    fail(400, 'bad_request', 'Virheellinen pyyntö.');
}
$sid = $valid($in['sid'] ?? null) ? (string) $in['sid'] : bin2hex(random_bytes(16));
$thread = 'web:' . $sid;
$text = trim(mb_substr(is_string($in['text'] ?? null) ? $in['text'] : '', 0, 1000));
$reply = is_string($in['reply'] ?? null) ? (string) $in['reply'] : null;
$name = trim(mb_substr(is_string($in['name'] ?? null) ? strip_tags($in['name']) : '', 0, 60));
$lang = in_array($in['lang'] ?? '', ['fi', 'sv', 'en'], true) ? (string) $in['lang'] : 'fi';

$data = wa_store(fn (array $d): array => $d);
$t = $data['threads'][$thread] ?? null;
if ($reply !== null) {
    // Vain vaihtoehdot, joita agentti on tälle asiakkaalle tarjonnut, sekä aloitusvalikko.
    $offered = ['m:book', 'm:prices', 'm:human'];
    foreach ($t['msgs'] ?? [] as $m) {
        foreach ($m['opts'] ?? [] as $o) {
            $offered[] = $o[0];
        }
    }
    if (!in_array($reply, $offered, true)) {
        fail(400, 'bad_choice', 'Tuntematon valinta.');
    }
    $label = $reply;
    foreach (array_reverse($t['msgs'] ?? []) as $m) {
        foreach ($m['opts'] ?? [] as $o) {
            if ($o[0] === $reply) {
                $label = $o[1];
                break 2;
            }
        }
    }
    $text = $label === $reply ? ($in['label'] ?? $reply) : $label;
    $text = mb_substr(is_string($text) ? $text : $reply, 0, 100);
} elseif ($text === '') {
    fail(400, 'bad_text', 'Viesti on tyhjä.');
}
$msgId = 'web.' . bin2hex(random_bytes(8));
wa_store(function (array $d) use ($thread, $name, $msgId, $text, $lang): array {
    $new = !isset($d['threads'][$thread]);
    $d = wa_add_message($d, $thread, $name !== '' ? $name : null, ['id' => $msgId, 'me' => false, 'text' => $text, 'ts' => time()]);
    if ($new) {
        $d['threads'][$thread]['lang'] = $lang;
        $d['threads'][$thread]['page'] = mb_substr((string) ($_SERVER['HTTP_REFERER'] ?? ''), 0, 200);
    }
    return $d;
});

$profile = profile_load();
if (!empty($profile['auto_reply'])) {
    @set_time_limit(120);
    try {
        agent_handle($config, wa_config($config) ?? [], $profile, $thread, $msgId, $reply, $name);
    } catch (Throwable $e) {
        error_log('Opas chat: ' . $e->getMessage() . ' @' . $e->getLine());
    }
}
$data = wa_store(fn (array $d): array => $d);
out(200, ['ok' => true, 'sid' => $sid, 'msgs' => chat_out($data, $thread), 'auto' => !empty($profile['auto_reply'])]);
