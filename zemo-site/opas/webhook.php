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
                    $incoming['n' . $from] = (string) $m['id'];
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

// ---------- 4) Automaattivastaus Clauden avulla ----------
$config = opas_config();
$profile = profile_load();
if ($incoming === [] || empty($profile['auto_reply']) || is_placeholder($config['anthropic_api_key'] ?? null)) {
    http_response_code(200);
    echo 'OK';
    exit;
}
respond_and_continue(); // Meta saa vastauksen heti; työ jatkuu taustalla
// Asiakkaat lähettävät usein monta viestiä peräkkäin: odotetaan hetki ja vastataan kerralla.
sleep(max(0, min(30, (int) ($config['auto_reply_delay'] ?? 6))));
foreach ($incoming as $key => $msgId) {
    auto_reply($config, $wa, $profile, substr((string) $key, 1), $msgId);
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

/** Onko keskustelun viimeisin viesti yhä tämä asiakkaan viesti (ei uudempaa viestiä eikä omistajan vastausta)? */
function still_latest(array $t, string $msgId): bool
{
    $last = end($t['msgs']);
    return is_array($last) && empty($last['me']) && ($last['id'] ?? '') === $msgId;
}

function auto_reply(array $config, array $wa, array $profile, string $from, string $msgId): void
{
    if ($from === '' || $from === ($profile['owner_phone'] ?? '')) {
        return; // ei vastata omistajan omiin viesteihin
    }
    $perDay = (int) ($config['auto_reply_per_day'] ?? 100);
    $thread = null;
    // Varataan vastausvuoro lukittuna, jotta samaan viestiin ei vastata kahdesti.
    wa_store(function (array $d) use ($from, $msgId, $perDay, &$thread): array {
        $t = $d['threads'][$from] ?? null;
        if ($t === null || !still_latest($t, $msgId) || ($t['auto_claim'] ?? '') === $msgId) {
            return $d;
        }
        $now = time();
        $aiThread = 0;
        $aiDay = 0;
        foreach ($d['threads'] as $id => $x) {
            foreach ($x['msgs'] as $m) {
                if (!empty($m['ai']) && $m['ts'] > $now - 86400) {
                    $aiDay++;
                    if ((string) $id === $from && $m['ts'] > $now - 3600) {
                        $aiThread++;
                    }
                }
            }
        }
        if ($aiThread >= 4 || $aiDay >= $perDay) {
            return $d; // suoja silmukoita ja roskapostia vastaan
        }
        $t['auto_claim'] = $msgId;
        $d['threads'][$from] = $t;
        $thread = $t;
        return $d;
    });
    if ($thread === null) {
        return;
    }

    $reply = claude_complete($config, auto_system($profile), auto_prompt($profile, $thread), (string) ($config['auto_reply_effort'] ?? 'low'));
    if ($reply === null || str_contains($reply, 'NO_REPLY')) {
        return;
    }
    $reply = mb_substr($reply, 0, 1500);

    // Jos asiakas kirjoitti lisää tai omistaja ehti vastata sillä välin, ei lähetetä.
    $fresh = wa_store(fn (array $d): array => $d)['threads'][$from] ?? null;
    if ($fresh === null || !still_latest($fresh, $msgId)) {
        return;
    }
    $r = wa_send($wa, $from, $reply);
    if (!$r['ok']) {
        error_log('Opas auto-reply: ' . $r['message']);
        return;
    }
    wa_store(fn (array $d): array => wa_add_message($d, $from, null, [
        'id' => $r['id'], 'me' => true, 'ai' => true, 'text' => $reply, 'ts' => time(), 'status' => 'sent',
    ]));
}

function auto_system(array $p): string
{
    $name = $p['name'] ?: 'the company';
    $owner = $p['owner'] ?: 'the owner';
    $slots = $p['free_slots'] ?? [];
    $slotText = $slots === [] ? 'not available' : implode(', ', $slots) . ' (from the calendar, updated ' . date('j.n. H:i', (int) ($p['updated'] ?? time())) . ')';
    return <<<TXT
You are "Opas", the WhatsApp assistant of {$name} ({$p['type']}), a small business in Finland owned by {$owner}. You answer customers' WhatsApp messages on the company's behalf.

What you know about the business:
- Opening hours: {$p['hours']}
- Services and prices:
{$p['services']}
- Notes: {$p['notes']}
- Tone: {$p['tone']}
- Free times for a visit this week: {$slotText}

Rules:
- Reply in the customer's own language (Finnish, Swedish or English). Write like a friendly WhatsApp chat: short, at most 3-4 short sentences, no Markdown, at most one emoji.
- Use only the information above. Quote list prices as they are written ("alkaen" / "from"); never invent prices, discounts, availability or promises.
- If the customer wants a visit or a job done, ask for the address if it is missing, suggest one or two of the free times as options and say that {$owner} will confirm.
- For complaints, cancellations, invoices, anything sensitive, or anything you cannot answer from the information above: thank them and say that {$owner} will get back to them soon.
- If asked, say you are Opas, {$name}'s automatic assistant. Do not pretend to be a person.
- Do not repeat a greeting or information you already gave in this conversation.
- If no reply is needed (for example the customer only thanked, sent an emoji, or the conversation is clearly finished), output exactly NO_REPLY.
TXT;
}

function auto_prompt(array $p, array $t): string
{
    $biz = $p['name'] ?: 'Company';
    $who = $t['name'] ?: 'Customer';
    $lines = [];
    foreach (array_slice($t['msgs'], -20) as $m) {
        $lines[] = ($m['me'] ? $biz . (!empty($m['ai']) ? ' (Opas)' : '') : $who) . ' [' . date('j.n. H:i', (int) $m['ts']) . ']: ' . $m['text'];
    }
    return "WhatsApp conversation so far (oldest first):\n" . implode("\n", $lines)
        . "\n\nWrite the next WhatsApp message from {$biz} to {$who}. Output only the message text, or NO_REPLY.";
}
