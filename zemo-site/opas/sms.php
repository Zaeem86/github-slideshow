<?php
/**
 * Opas – saapuvat tekstiviestit (Twilio).
 * Twilio Console → Phone Numbers → oma numero → Messaging → "A message comes in":
 *   Webhook, HTTP POST, https://zemo-services.fi/opas/sms.php
 * Twilion allekirjoitus tarkistetaan, joten vain Twilio voi lähettää viestejä tänne.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/agent.php';

header('X-Robots-Tag: noindex, nofollow');
header('Cache-Control: no-store');

$sms = sms_cfg();
if ($sms === null) {
    http_response_code(503);
    exit('SMS not configured');
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    exit;
}
if (!sms_signature_ok($sms, $_POST, (string) ($_SERVER['HTTP_X_TWILIO_SIGNATURE'] ?? ''))) {
    http_response_code(403);
    exit('Bad signature');
}

$from = '+' . preg_replace('/\D+/', '', (string) ($_POST['From'] ?? ''));
$id = preg_replace('/[^A-Za-z0-9]/', '', (string) ($_POST['MessageSid'] ?? '')) ?: 'sms.' . bin2hex(random_bytes(8));
$text = trim(mb_substr((string) ($_POST['Body'] ?? ''), 0, 1600));
if (strlen($from) < 8 || $text === '') {
    respond_and_continue('<Response/>', 'text/xml');
    exit;
}
$thread = 'sms:' . $from;
wa_store(fn (array $d): array => wa_add_message($d, $thread, null, ['id' => $id, 'me' => false, 'text' => $text, 'ts' => time()]));

// Twilio saa tyhjän vastauksen heti; agentti vastaa erikseen REST-rajapinnan kautta.
respond_and_continue('<Response/>', 'text/xml');
$config = opas_config();
$profile = profile_load();
if (!empty($profile['auto_reply'])) {
    sleep(max(0, min(30, (int) ($config['auto_reply_delay'] ?? 5))));
    try {
        agent_handle($config, wa_config($config) ?? [], $profile, $thread, $id, null, '');
    } catch (Throwable $e) {
        error_log('Opas sms: ' . $e->getMessage() . ' @' . $e->getLine());
    }
}
