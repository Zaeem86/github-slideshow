<?php
/**
 * Opas – ajastetut tehtävät: muistutukset päivää ennen, arvostelupyynnöt ja kutsut uudelle käynnille.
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
$wa = wa_config($config);
if ($wa === null) {
    exit("WhatsApp not configured\n");
}
echo json_encode(agent_cron($config, $wa, profile_load(), true)) . "\n";
