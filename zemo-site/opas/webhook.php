<?php
/**
 * Opas – WhatsApp-webhook.
 * Meta (WhatsApp Cloud API) kutsuu tätä osoitetta, kun asiakas lähettää viestin
 * tai lähetetyn viestin tila muuttuu. Viestit tallennetaan palvelimelle, ja
 * sovellus hakee ne wa.php:n kautta.
 *
 * Webhook-osoite Metan hallintapaneeliin: https://zemo-services.fi/opas/webhook.php
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/agent.php';

header('X-Robots-Tag: noindex, nofollow');
header('Cache-Control: no-store');

$wa = wa_config(opas_config());
if ($wa === null) {
    http_response_code(503);
    exit('WhatsApp not configured');
}

// ---------- 1) Osoitteen vahvistus (Meta lähettää GET-pyynnön kerran) ----------
// PHP muuttaa parametrien pisteet alaviivoiksi: hub.mode -> hub_mode.
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $mode = (string) ($_GET['hub_mode'] ?? '');
    $token = (string) ($_GET['hub_verify_token'] ?? '');
    $challenge = (string) ($_GET['hub_challenge'] ?? '');
    if ($mode === 'subscribe' && $wa['verify_token'] !== '' && hash_equals($wa['verify_token'], $token)) {
        header('Content-Type: text/plain; charset=utf-8');
        echo preg_replace('/[^A-Za-z0-9_\-]/', '', $challenge);
        exit;
    }
    http_response_code(403);
    exit('Forbidden');
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    exit;
}

// ---------- 2) Allekirjoituksen tarkistus: vain Meta voi lähettää viestejä ----------
$raw = (string) file_get_contents('php://input');
$sig = (string) ($_SERVER['HTTP_X_HUB_SIGNATURE_256'] ?? '');
$expected = 'sha256=' . hash_hmac('sha256', $raw, $wa['app_secret']);
if ($sig === '' || !hash_equals($expected, $sig)) {
    http_response_code(403);
    exit('Bad signature');
}

$payload = json_decode($raw, true);
if (!is_array($payload)) {
    http_response_code(400);
    exit;
}

/** Viestin teksti tyypin mukaan. */
function message_text(array $m): string
{
    $type = (string) ($m['type'] ?? '');
    return match ($type) {
        'text' => (string) ($m['text']['body'] ?? ''),
        'button' => (string) ($m['button']['text'] ?? ''),
        'interactive' => (string) ($m['interactive']['button_reply']['title'] ?? $m['interactive']['list_reply']['title'] ?? '[interactive]'),
        'image', 'video', 'document', 'audio', 'sticker' => '[' . $type . ']' . (isset($m[$type]['caption']) ? ' ' . $m[$type]['caption'] : ''),
        'location' => '[location] ' . trim(($m['location']['name'] ?? '') . ' ' . ($m['location']['address'] ?? '')),
        'reaction' => (string) ($m['reaction']['emoji'] ?? ''),
        default => '[' . ($type !== '' ? $type : 'message') . ']',
    };
}

// ---------- 3) Tallennus ----------
$incoming = []; // keskustelu => viimeisimmän tekstiviestin id (automaattivastausta varten)
wa_store(function (array $data) use ($payload, $wa, &$incoming): array {
    foreach ($payload['entry'] ?? [] as $entry) {
        foreach ($entry['changes'] ?? [] as $change) {
            $v = $change['value'] ?? [];
            if (($change['field'] ?? '') !== 'messages' || !is_array($v)) {
                continue;
            }
            // Vain tämän yrityksen numerolle tulleet.
            if (isset($v['metadata']['phone_number_id']) && (string) $v['metadata']['phone_number_id'] !== $wa['phone_number_id']) {
                continue;
            }
            $names = [];
            foreach ($v['contacts'] ?? [] as $c) {
                if (isset($c['wa_id'])) {
                    $names[(string) $c['wa_id']] = (string) ($c['profile']['name'] ?? '');
                }
            }
            foreach ($v['messages'] ?? [] as $m) {
                $from = preg_replace('/\D+/', '', (string) ($m['from'] ?? '')) ?? '';
                if ($from === '' || !isset($m['id'])) {
                    continue;
                }
                $text = mb_substr(message_text($m), 0, 4096);
                if (($m['type'] ?? '') === 'reaction' && $text === '') {
                    continue; // reaktion poisto
                }
                $data = wa_add_message($data, $from, $names[$from] ?? null, [
                    'id' => (string) $m['id'],
                    'me' => false,
                    'text' => $text,
                    'ts' => (int) ($m['timestamp'] ?? time()),
                ]);
                if (in_array($m['type'] ?? '', ['text', 'button', 'interactive'], true)) {
                    // Painikkeen / listan tunniste (vastaukset agentin omiin painikkeisiin ja viestipohjiin)
                    $replyId = $m['interactive']['button_reply']['id'] ?? $m['interactive']['list_reply']['id'] ?? $m['button']['payload'] ?? null;
                    $incoming['n' . $from] = ['id' => (string) $m['id'], 'reply' => is_string($replyId) ? $replyId : null, 'name' => $names[$from] ?? ''];
                }
            }
            // Lähetettyjen viestien tila: sent / delivered / read / failed
            foreach ($v['statuses'] ?? [] as $st) {
                $to = preg_replace('/\D+/', '', (string) ($st['recipient_id'] ?? '')) ?? '';
                if (!isset($data['threads'][$to])) {
                    continue;
                }
                foreach ($data['threads'][$to]['msgs'] as &$msg) {
                    // Tilat voivat saapua väärässä järjestyksessä: älä palaa taaksepäin.
                    $rank = ['sent' => 1, 'delivered' => 2, 'read' => 3, 'failed' => 4];
                    $new = (string) ($st['status'] ?? '');
                    if (($msg['id'] ?? null) === ($st['id'] ?? '') && ($rank[$new] ?? 0) > ($rank[$msg['status'] ?? ''] ?? 0)) {
                        $msg['status'] = $new;
                        if (($st['status'] ?? '') === 'failed') {
                            $msg['error'] = (string) ($st['errors'][0]['title'] ?? $st['errors'][0]['message'] ?? 'failed');
                        }
                    }
                }
                unset($msg);
            }
        }
    }
    return $data;
});

// ---------- 4) Tekoälyagentti vastaa ----------
$config = opas_config();
$profile = profile_load();
if ($incoming === [] || empty($profile['auto_reply'])) {
    http_response_code(200);
    echo 'OK';
    try {
        agent_cron($config, $wa, $profile);
    } catch (Throwable $e) {
        error_log('Opas cron: ' . $e->getMessage());
    }
    exit;
}
respond_and_continue(); // Meta saa vastauksen heti; työ jatkuu taustalla
// Painikkeisiin vastataan heti. Vapaassa tekstissä odotetaan hetki, koska asiakkaat lähettävät usein monta viestiä peräkkäin.
$anyText = array_filter($incoming, fn ($x) => $x['reply'] === null) !== [];
if ($anyText) {
    sleep(max(0, min(30, (int) ($config['auto_reply_delay'] ?? 5))));
}
foreach ($incoming as $key => $x) {
    try {
        agent_handle($config, $wa, $profile, substr((string) $key, 1), $x['id'], $x['reply'], $x['name']);
    } catch (Throwable $e) {
        error_log('Opas agent: ' . $e->getMessage() . ' @' . $e->getLine());
    }
}
try {
    agent_cron($config, $wa, $profile);
} catch (Throwable $e) {
    error_log('Opas cron: ' . $e->getMessage());
}

function respond_and_continue(): void
{
    ignore_user_abort(true);
    @set_time_limit(240);
    http_response_code(200);
    header('Content-Type: text/plain');
    header('Content-Length: 2');
    header('Connection: close');
    echo 'OK';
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
