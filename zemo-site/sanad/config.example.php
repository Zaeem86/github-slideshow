<?php
/**
 * Sanad – asetukset.
 * 1) Kopioi tämä tiedosto nimellä sanad-config.php KOTIKANSIOOSI (public_html-kansion
 *    yläpuolelle) – turvallisin paikka. Tai nimellä config.php tähän sanad-kansioon.
 * 2) Lisää Anthropic API -avain ja vaihda käyttökoodi.
 */
return [
    // API-avain: https://platform.claude.com → API Keys
    'anthropic_api_key' => 'sk-ant-XXXX',

    // Koodi, joka kysytään sovelluksessa kerran per laite. Tyhjä = ei koodia (ei suositella).
    'access_code' => 'vaihda-tama-koodi',

    // Malli ja ajattelun taso (low / medium / high)
    'model' => 'claude-opus-5-5',
    'effort' => 'medium',

    // Pyyntöjä tunnissa yhdestä IP-osoitteesta
    'max_requests_per_hour' => 150,
];
