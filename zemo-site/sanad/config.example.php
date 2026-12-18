<?php
/**
 * Sanad – asetukset.
 * 1) Kopioi tämä tiedosto nimellä sanad-config.php KOTIKANSIOOSI (public_html-kansion
 *    yläpuolelle) – turvallisin paikka. Tai nimellä config.php tähän sanad-kansioon.
 * 2) Lisää avaimet ja vaihda käyttökoodi.
 */
return [
    // Claude: API-avain osoitteesta https://platform.claude.com → API Keys
    'anthropic_api_key' => 'sk-ant-XXXX',

    // Koodi, joka kysytään sovelluksessa kerran per laite. Tyhjä = ei koodia (ei suositella).
    'access_code' => 'vaihda-tama-koodi',

    // Malli ja ajattelun taso (low / medium / high)
    'model' => 'claude-opus-5-5',
    'effort' => 'medium',

    // Claude-pyyntöjä tunnissa yhdestä IP-osoitteesta
    'max_requests_per_hour' => 150,

    // WhatsApp Business (Meta for Developers → oma sovellus → WhatsApp → API Setup)
    'whatsapp' => [
        // Pysyvä System User -avain (Business-asetukset → Järjestelmäkäyttäjät)
        'token' => 'EAAXXXX',
        // "Phone number ID" (ei itse puhelinnumero)
        'phone_number_id' => 'XXXX',
        // Sovelluksen salaisuus: App settings → Basic → App secret
        'app_secret' => 'XXXX',
        // Keksi pitkä satunnainen merkkijono ja kirjoita sama Metan webhook-asetuksiin ("Verify token")
        'verify_token' => 'XXXX-keksi-oma-pitka-merkkijono',
        // Graph API -versio (näkyy Metan API Setup -sivun esimerkeissä)
        'graph_version' => 'v23.0',
    ],
];
