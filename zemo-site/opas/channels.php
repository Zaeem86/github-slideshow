<?php
/**
 * Opas – asiakaskanavat. Sama agentti ja sama ajanvaraus kaikissa kanavissa:
 *   WhatsApp   keskustelu = numero, esim. 358401234567
 *   Verkkosivu web:<istunto>      (chat.php + widget.js)
 *   Sähköposti mail:<osoite>      (IMAP-postilaatikko, cron.php)
 *   Messenger  fb:<PSID>          (webhook.php)
 *   Instagram  ig:<IGSID>         (webhook.php)
 *   SMS        sms:+358…          (sms.php, Twilio)
 * Ei avata suoraan selaimesta.
 */

declare(strict_types=1);

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === 'channels.php') {
    http_response_code(404);
    exit;
}

const CHANNELS = ['wa', 'web', 'mail', 'fb', 'ig', 'sms'];

/** Keskustelun kanava tunnisteen etuliitteestä. */
function ch_of(string $thread): string
{
    $p = strstr($thread, ':', true);
    return in_array($p, ['web', 'mail', 'fb', 'ig', 'sms'], true) ? $p : 'wa';
}

/** Yhteystieto näytettäväksi sovelluksessa. */
function ch_contact(string $thread): string
{
    $rest = (string) substr($thread, strlen(ch_of($thread)) + 1);
    return match (ch_of($thread)) {
        'wa' => '+' . $thread,
        'mail', 'sms' => $rest,
        'web' => 'Chat ' . strtoupper(substr($rest, 0, 4)),
        'fb' => 'Messenger …' . substr($rest, -4),
        'ig' => 'Instagram …' . substr($rest, -4),
    };
}

function ch_cfg(): array
{
    static $c = null;
    return $c ??= opas_config();
}

/** Mitkä kanavat on otettu käyttöön asetustiedostossa. */
function ch_enabled(): array
{
    $c = ch_cfg();
    return [
        'wa' => wa_config($c) !== null,
        'web' => (bool) ($c['web_chat']['enabled'] ?? true),
        'mail' => mail_cfg() !== null,
        'fb' => meta_dm_cfg('fb') !== null,
        'ig' => meta_dm_cfg('ig') !== null,
        'sms' => sms_cfg() !== null,
    ];
}

/**
 * Voiko asiakkaalle lähettää vapaan viestin nyt?
 * WhatsApp, Messenger ja Instagram: 24 h asiakkaan viimeisestä viestistä. Muut aina.
 */
function ch_window_open(string $thread, array $t, int $hours = 24): bool
{
    if (in_array(ch_of($thread), ['wa', 'fb', 'ig'], true)) {
        return isset($t['last_in']) && time() - (int) $t['last_in'] < $hours * 3600;
    }
    return true;
}

function ch_hint(string $lang): string
{
    return ['fi' => 'Vastaa numerolla.', 'sv' => 'Svara med en siffra.', 'en' => 'Reply with a number.'][$lang] ?? 'Vastaa numerolla.';
}

/** Vaihtoehdot numeroituna tekstinä kanaville, joissa ei ole painikkeita. */
function ch_numbered(string $text, array $opts, string $lang): string
{
    if ($opts === []) {
        return $text;
    }
    $lines = [];
    foreach ($opts as $i => $o) {
        $lines[] = ($i + 1) . ') ' . $o[1] . (isset($o[2]) && $o[2] !== '' ? ' – ' . $o[2] : '');
    }
    return $text . "\n\n" . implode("\n", $lines) . "\n" . ch_hint($lang);
}

/** Asiakas vastasi numerolla tai vaihtoehdon nimellä: palauttaa vaihtoehdon tunnisteen. */
function ch_pick(array $t, string $text): ?string
{
    $opts = $t['opts'] ?? [];
    $s = trim($text);
    if ($opts === [] || $s === '') {
        return null;
    }
    if (preg_match('/^(\d{1,2})[.)]?$/', $s, $m) && isset($opts[(int) $m[1] - 1])) {
        return $opts[(int) $m[1] - 1][0];
    }
    foreach ($opts as $o) {
        if (mb_strtolower($o[1]) === mb_strtolower($s)) {
            return $o[0];
        }
    }
    return null;
}

/**
 * Lähettää agentin tai omistajan viestin oikeaan kanavaan.
 * $opts = [[id, otsikko, kuvaus?], …] (painikkeet tai lista). $asList = näytä listana (WhatsApp).
 * Palauttaa ['ok'=>true,'id'=>…,'text'=>lähetetty teksti] tai ['ok'=>false,'type'=>…,'message'=>…].
 */
function ch_send(array $wa, string $to, string $text, array $opts = [], ?array $list = null, string $lang = 'fi'): array
{
    $ch = ch_of($to);
    $rest = (string) substr($to, strlen($ch) + 1);
    switch ($ch) {
        case 'wa':
            if ($wa === []) {
                return ['ok' => false, 'type' => 'not_configured', 'message' => 'WhatsApp ei ole käytössä.'];
            }
            if ($list !== null && $opts !== []) {
                $msg = ['type' => 'interactive', 'interactive' => ['type' => 'list', 'body' => ['text' => $text], 'action' => [
                    'button' => cut($list['button'], 20),
                    'sections' => [['title' => cut($list['title'], 24), 'rows' => array_map(fn ($r) => array_filter([
                        'id' => $r[0], 'title' => cut($r[1], 24), 'description' => isset($r[2]) && $r[2] !== '' ? cut($r[2], 72) : null,
                    ], fn ($v) => $v !== null), array_slice($opts, 0, 10))]],
                ]]];
            } elseif ($opts !== []) {
                $msg = ['type' => 'interactive', 'interactive' => ['type' => 'button', 'body' => ['text' => $text], 'action' => [
                    'buttons' => array_map(fn ($b) => ['type' => 'reply', 'reply' => ['id' => $b[0], 'title' => cut($b[1], 20)]], array_slice($opts, 0, 3)),
                ]]];
            } else {
                $msg = ['type' => 'text', 'text' => ['preview_url' => true, 'body' => $text]];
            }
            return wa_post($wa, $to, $msg) + ['text' => $text];
        case 'web':
            // Verkkochat hakee viestit palvelimelta; painikkeet näytetään sivulla.
            return ['ok' => true, 'id' => 'web.' . bin2hex(random_bytes(8)), 'text' => $text];
        case 'fb':
        case 'ig':
            // Messenger ja Instagram: pikavastaukset (enintään 13) + numerolista kuvauksille
            $body = $list !== null ? ch_numbered($text, $opts, $lang) : $text;
            return meta_dm_send($ch, $rest, cut($body, $ch === 'ig' ? 1000 : 2000), array_slice($opts, 0, 13)) + ['text' => $body];
        case 'sms':
            $body = ch_numbered($text, $opts, $lang);
            return sms_send($rest, $body) + ['text' => $body];
        case 'mail':
            $body = ch_numbered($text, $opts, $lang);
            return mail_send($to, $rest, $body) + ['text' => $body];
    }
    return ['ok' => false, 'type' => 'bad_channel', 'message' => 'Tuntematon kanava.'];
}

// ================= Messenger ja Instagram =================

/** Asetukset: 'messenger' => [page_id, page_token], 'instagram' => [account_id, token]. */
function meta_dm_cfg(string $ch): ?array
{
    $c = ch_cfg()[$ch === 'fb' ? 'messenger' : 'instagram'] ?? null;
    $id = $ch === 'fb' ? ($c['page_id'] ?? null) : ($c['account_id'] ?? null);
    $token = $ch === 'fb' ? ($c['page_token'] ?? null) : ($c['token'] ?? null);
    if (!is_array($c) || is_placeholder($id) || is_placeholder($token)) {
        return null;
    }
    $w = ch_cfg()['whatsapp'] ?? [];
    return [
        'id' => (string) $id,
        'token' => (string) $token,
        'graph_version' => (string) ($c['graph_version'] ?? $w['graph_version'] ?? 'v23.0'),
        'graph_base' => rtrim((string) ($c['graph_base'] ?? 'https://graph.facebook.com'), '/'),
    ];
}

function meta_dm_send(string $ch, string $recipient, string $text, array $quick): array
{
    $m = meta_dm_cfg($ch);
    if ($m === null) {
        return ['ok' => false, 'type' => 'not_configured', 'message' => ($ch === 'fb' ? 'Messenger' : 'Instagram') . ' ei ole käytössä.'];
    }
    $message = ['text' => $text];
    if ($quick !== []) {
        $message['quick_replies'] = array_map(fn ($o) => ['content_type' => 'text', 'title' => cut($o[1], 20), 'payload' => $o[0]], $quick);
    }
    require_vendor();
    $http = new GuzzleHttp\Client(['timeout' => 20.0, 'http_errors' => false]);
    try {
        $res = $http->post($m['graph_base'] . '/' . rawurlencode($m['graph_version']) . '/' . rawurlencode($m['id']) . '/messages', [
            'headers' => ['Authorization' => 'Bearer ' . $m['token']],
            'json' => ['recipient' => ['id' => $recipient], 'messaging_type' => 'RESPONSE', 'message' => $message],
        ]);
    } catch (Throwable $e) {
        error_log('Opas ' . $ch . ': ' . $e->getMessage());
        return ['ok' => false, 'type' => 'connection_error', 'message' => 'Yhteys Metaan epäonnistui.'];
    }
    $body = json_decode((string) $res->getBody(), true);
    if ($res->getStatusCode() < 400 && isset($body['message_id'])) {
        return ['ok' => true, 'id' => (string) $body['message_id']];
    }
    $err = $body['error'] ?? [];
    error_log('Opas ' . $ch . ': error ' . ($err['code'] ?? '') . '/' . ($err['error_subcode'] ?? '') . ' ' . ($err['message'] ?? ''));
    if ((int) ($err['code'] ?? 0) === 10 || (int) ($err['error_subcode'] ?? 0) === 2018278) {
        return ['ok' => false, 'type' => 'window_closed', 'message' => 'Asiakas ei ole kirjoittanut 24 tuntiin, joten Meta ei salli viestiä.'];
    }
    if ((int) ($err['code'] ?? 0) === 190) {
        return ['ok' => false, 'type' => 'token_invalid', 'message' => 'Metan avain (token) on vanhentunut tai virheellinen.'];
    }
    return ['ok' => false, 'type' => 'meta_error', 'message' => 'Meta hylkäsi viestin: ' . (string) ($err['message'] ?? 'tuntematon virhe')];
}

/** Metan sovelluksen salaisuus ja vahvistusmerkkijono (WhatsApp, Messenger ja Instagram voivat käyttää samaa sovellusta). */
function meta_app(): ?array
{
    foreach (['whatsapp', 'messenger', 'instagram'] as $k) {
        $c = ch_cfg()[$k] ?? null;
        if (is_array($c) && !is_placeholder($c['app_secret'] ?? null)) {
            return ['app_secret' => (string) $c['app_secret'], 'verify_token' => is_placeholder($c['verify_token'] ?? null) ? '' : (string) $c['verify_token']];
        }
    }
    return null;
}

// ================= SMS (Twilio) =================

function sms_cfg(): ?array
{
    $c = ch_cfg()['sms'] ?? null;
    if (!is_array($c) || is_placeholder($c['account_sid'] ?? null) || is_placeholder($c['auth_token'] ?? null) || is_placeholder($c['from'] ?? null)) {
        return null;
    }
    return [
        'sid' => (string) $c['account_sid'],
        'token' => (string) $c['auth_token'],
        'from' => (string) $c['from'],
        'api_base' => rtrim((string) ($c['api_base'] ?? 'https://api.twilio.com'), '/'),
        'webhook_url' => (string) ($c['webhook_url'] ?? ''),
    ];
}

function sms_send(string $to, string $text): array
{
    $s = sms_cfg();
    if ($s === null) {
        return ['ok' => false, 'type' => 'not_configured', 'message' => 'SMS ei ole käytössä.'];
    }
    require_vendor();
    $http = new GuzzleHttp\Client(['timeout' => 20.0, 'http_errors' => false]);
    try {
        $res = $http->post($s['api_base'] . '/2010-04-01/Accounts/' . rawurlencode($s['sid']) . '/Messages.json', [
            'auth' => [$s['sid'], $s['token']],
            'form_params' => ['To' => $to, 'From' => $s['from'], 'Body' => cut($text, 1500)],
        ]);
    } catch (Throwable $e) {
        error_log('Opas sms: ' . $e->getMessage());
        return ['ok' => false, 'type' => 'connection_error', 'message' => 'Yhteys SMS-palveluun epäonnistui.'];
    }
    $body = json_decode((string) $res->getBody(), true);
    if ($res->getStatusCode() < 400 && isset($body['sid'])) {
        return ['ok' => true, 'id' => (string) $body['sid']];
    }
    error_log('Opas sms: ' . ($body['code'] ?? '') . ' ' . ($body['message'] ?? ''));
    return ['ok' => false, 'type' => 'sms_error', 'message' => 'SMS-palvelu hylkäsi viestin: ' . (string) ($body['message'] ?? 'tuntematon virhe')];
}

/** Twilion allekirjoitus: base64(HMAC-SHA1(auth token, osoite + parametrit aakkosjärjestyksessä)). */
function sms_signature_ok(array $s, array $params, string $sig): bool
{
    $url = $s['webhook_url'] !== '' ? $s['webhook_url'] : 'https://' . ($_SERVER['HTTP_HOST'] ?? '') . ($_SERVER['REQUEST_URI'] ?? '');
    ksort($params, SORT_STRING);
    $data = $url;
    foreach ($params as $k => $v) {
        $data .= $k . (is_array($v) ? implode('', $v) : $v);
    }
    return $sig !== '' && hash_equals(base64_encode(hash_hmac('sha1', $data, $s['token'], true)), $sig);
}

// ================= Sähköposti =================

/** Asetukset: 'email' => [address, name, imap, user, password]. Saapuva posti luetaan IMAPilla (PHP:n imap-laajennus). */
function mail_cfg(): ?array
{
    $c = ch_cfg()['email'] ?? null;
    if (!is_array($c) || is_placeholder($c['address'] ?? null) || !filter_var((string) $c['address'], FILTER_VALIDATE_EMAIL)) {
        return null;
    }
    return [
        'address' => (string) $c['address'],
        'name' => (string) ($c['name'] ?? ''),
        'imap' => is_placeholder($c['imap'] ?? null) ? '' : (string) $c['imap'],
        'user' => (string) ($c['user'] ?? $c['address']),
        'password' => is_placeholder($c['password'] ?? null) ? '' : (string) $c['password'],
        'owner_copy' => filter_var((string) ($c['owner_copy'] ?? ''), FILTER_VALIDATE_EMAIL) ? (string) $c['owner_copy'] : '',
    ];
}

function mail_header(string $s): string
{
    return preg_match('/[^\x20-\x7e]/', $s) ? mb_encode_mimeheader($s, 'UTF-8', 'B', "\r\n") : $s;
}

/** Lähettää vastauksen samaan sähköpostiketjuun (palvelimen mail()-funktiolla). */
function mail_send(string $thread, string $to, string $text, ?string $subject = null): array
{
    $m = mail_cfg();
    if ($m === null) {
        return ['ok' => false, 'type' => 'not_configured', 'message' => 'Sähköposti ei ole käytössä.'];
    }
    if (!filter_var($to, FILTER_VALIDATE_EMAIL)) {
        return ['ok' => false, 'type' => 'bad_address', 'message' => 'Sähköpostiosoite on virheellinen.'];
    }
    $t = $thread !== '' ? (wa_store(fn (array $d): array => $d)['threads'][$thread] ?? []) : [];
    $subj = $subject ?? (isset($t['subject']) && $t['subject'] !== '' ? (preg_match('/^(re|sv|vs):/i', $t['subject']) ? $t['subject'] : 'Re: ' . $t['subject']) : ($m['name'] ?: 'Opas'));
    $domain = substr(strrchr($m['address'], '@') ?: '@opas.local', 1);
    $id = '<opas.' . bin2hex(random_bytes(10)) . '@' . $domain . '>';
    $headers = [
        'From' => mail_header($m['name'] !== '' ? $m['name'] : 'Opas') . ' <' . $m['address'] . '>',
        'Reply-To' => $m['address'],
        'Message-ID' => $id,
        'MIME-Version' => '1.0',
        'Content-Type' => 'text/plain; charset=UTF-8',
        'Content-Transfer-Encoding' => '8bit',
        'Auto-Submitted' => 'auto-replied',
        'X-Mailer' => 'Opas',
    ];
    if (!empty($t['mail_ref'])) {
        $headers['In-Reply-To'] = $t['mail_ref'];
        $headers['References'] = $t['mail_ref'];
    }
    $ok = @mail($to, mail_header(cut($subj, 150)), str_replace("\n", "\r\n", $text), $headers, '-f' . $m['address']);
    if (!$ok) {
        error_log('Opas mail: sending to ' . $to . ' failed');
        return ['ok' => false, 'type' => 'mail_error', 'message' => 'Sähköpostin lähetys epäonnistui palvelimella.'];
    }
    return ['ok' => true, 'id' => $id];
}

/** Lukee IMAPista ja palauttaa tekstiosan (text/plain, muuten HTML ilman tageja). */
function mail_body($imap, int $n): string
{
    $st = imap_fetchstructure($imap, $n);
    $parts = [];
    $walk = function ($p, string $num) use (&$walk, &$parts): void {
        if (!empty($p->parts)) {
            foreach ($p->parts as $i => $sub) {
                $walk($sub, $num === '' ? (string) ($i + 1) : $num . '.' . ($i + 1));
            }
            return;
        }
        $sub = strtolower((string) ($p->subtype ?? ''));
        if ((int) ($p->type ?? 0) === 0 && in_array($sub, ['plain', 'html'], true)) {
            $cs = 'UTF-8';
            foreach (array_merge($p->parameters ?? [], $p->dparameters ?? []) as $prm) {
                if (strtolower((string) $prm->attribute) === 'charset') {
                    $cs = (string) $prm->value;
                }
            }
            $parts[$sub] ??= [$num === '' ? '1' : $num, (int) ($p->encoding ?? 0), $cs];
        }
    };
    $walk($st, '');
    $pick = $parts['plain'] ?? $parts['html'] ?? null;
    if ($pick === null) {
        return '';
    }
    $raw = imap_fetchbody($imap, $n, $pick[0], FT_PEEK);
    $raw = match ($pick[1]) {
        3 => (string) base64_decode($raw),
        4 => quoted_printable_decode($raw),
        default => $raw,
    };
    if (strtoupper($pick[2]) !== 'UTF-8') {
        $raw = (string) @mb_convert_encoding($raw, 'UTF-8', $pick[2]);
    }
    if (!isset($parts['plain'])) {
        $raw = html_entity_decode(strip_tags(preg_replace('#<(br|/p|/div)[^>]*>#i', "\n", $raw) ?? ''), ENT_QUOTES, 'UTF-8');
    }
    return mail_strip_quote($raw);
}

/** Poistaa lainatun aiemman viestin vastauksesta. */
function mail_strip_quote(string $s): string
{
    $out = [];
    foreach (preg_split('/\r?\n/', $s) ?: [] as $line) {
        if (preg_match('/^\s*>/', $line) || preg_match('/^(On .+wrote:|.+ kirjoitti:|.+ skrev:|-{2,}\s*(Original|Alkuperäinen|Ursprungligt)|From: |Lähettäjä: |Från: )/i', trim($line))) {
            break;
        }
        $out[] = $line;
    }
    return trim(mb_substr(preg_replace("/\n{3,}/", "\n\n", implode("\n", $out)) ?? '', 0, 3000));
}

/**
 * Hakee uudet sähköpostit postilaatikosta (korkeintaan 2 min välein).
 * Palauttaa [[thread, id, name], …] agentille vastattavaksi.
 */
function mail_poll(bool $force = false): array
{
    $m = mail_cfg();
    if ($m === null || $m['imap'] === '' || $m['password'] === '' || !function_exists('imap_open')) {
        return [];
    }
    $stamp = dirname(wa_data_file()) . '/mail.json';
    $last = is_file($stamp) ? (int) file_get_contents($stamp) : 0;
    if (!$force && time() - $last < 120) {
        return [];
    }
    file_put_contents($stamp, (string) time(), LOCK_EX);
    $imap = @imap_open($m['imap'], $m['user'], $m['password'], 0, 1);
    if ($imap === false) {
        error_log('Opas mail: IMAP ' . (string) imap_last_error());
        return [];
    }
    $new = [];
    foreach (array_slice(imap_search($imap, 'UNSEEN') ?: [], 0, 30) as $n) {
        $h = imap_headerinfo($imap, $n);
        $raw = (string) imap_fetchheader($imap, $n);
        imap_setflag_full($imap, (string) $n, '\\Seen');
        $from = $h->from[0] ?? null;
        $addr = $from ? strtolower(($from->mailbox ?? '') . '@' . ($from->host ?? '')) : '';
        // Ohitetaan automaattiviestit, uutiskirjeet ja oma osoite (ei silmukoita).
        if (!filter_var($addr, FILTER_VALIDATE_EMAIL) || $addr === strtolower($m['address'])
            || preg_match('/^(no-?reply|mailer-daemon|postmaster|bounce)/i', $addr)
            || preg_match('/^(Auto-Submitted:\s*(?!no\b)|Precedence:\s*(bulk|list|junk)|List-Id:|X-Autoreply:)/im', $raw)) {
            continue;
        }
        $name = isset($from->personal) ? (string) imap_utf8($from->personal) : '';
        $subject = isset($h->subject) ? (string) imap_utf8($h->subject) : '';
        $msgId = trim((string) ($h->message_id ?? '')) ?: '<' . md5($raw) . '@opas>';
        $text = mail_body($imap, $n);
        $text = trim(($subject !== '' && !preg_match('/^(re|sv|vs):/i', $subject) ? $subject . "\n" : '') . $text);
        if ($text === '') {
            continue;
        }
        $thread = 'mail:' . $addr;
        wa_store(function (array $d) use ($thread, $name, $msgId, $text, $subject, $h): array {
            $d = wa_add_message($d, $thread, $name, ['id' => $msgId, 'me' => false, 'text' => $text, 'ts' => (int) ($h->udate ?? time())]);
            $d['threads'][$thread]['subject'] = mb_substr($subject, 0, 150);
            $d['threads'][$thread]['mail_ref'] = $msgId;
            return $d;
        });
        $new[$thread] = [$thread, $msgId, $name];
    }
    imap_close($imap);
    return array_values($new);
}
