<?php
/**
 * Opas – ajastetut tehtävät: uudet sähköpostit, muistutukset päivää ennen, arvostelupyynnöt
 * ja kutsut uudelle käynnille.
 * Lisää palvelimen ajastukseen (cron) 15 minuutin välein, esim.:
 *   * /15 * * * *  php /home/KAYTTAJA/public_html/opas/cron.php
 * tai osoitteena: https://oma-sivu.fi/opas/cron.php?key=CRON_KEY (asetus 'cron_key').
 * Ilman cronia tehtävät ajetaan, kun sovellus on auki tai viestejä tulee.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/agent.php';

$config = opas_config();
if (PHP_SAPI !== 'cli') {
    $key = (string) ($config['cron_key'] ?? '');
    if ($key === '' || !hash_equals($key, (string) ($_GET['key'] ?? ''))) {
        http_response_code(403);
        exit('Forbidden');
    }
    header('Content-Type: application/json');
}
$wa = wa_config($config) ?? [];
$profile = profile_load();
// Uudet sähköpostit: agentti vastaa (jos automaattivastaukset ovat päällä)
$mails = mail_poll(true);
if (!empty($profile['auto_reply'])) {
    foreach ($mails as [$thread, $id, $name]) {
        try {
            agent_handle($config, $wa, $profile, $thread, $id, null, $name);
        } catch (Throwable $e) {
            error_log('Opas mail: ' . $e->getMessage());
        }
    }
}
echo json_encode(agent_cron($config, $wa, $profile, true) + ['emails' => count($mails)]) . "\n";
