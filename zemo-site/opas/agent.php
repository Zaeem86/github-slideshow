<?php
/**
 * Opas – tekoälyagentti kaikkiin asiakaskanaviin (WhatsApp, verkkosivun chat,
 * sähköposti, Messenger, Instagram, SMS; ks. channels.php).
 * Vastaa asiakkaille, varaa ajat vapaista ajoista, kysyy yhden lisäkysymyksen,
 * muistuttaa päivää ennen, siirtää ja peruu varauksia, pyytää arvostelun,
 * kutsuu uudelle käynnille ja ohjaa tarvittaessa ihmiselle.
 * Ei avata suoraan selaimesta (webhook.php ja cron.php käyttävät tätä).
 */

declare(strict_types=1);

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === 'agent.php') {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/channels.php';

// ---------- tekstit (fi / sv / en) ----------
const AGENT_TXT = [
    'fi' => [
        'ask_phone' => 'Kirjoita myös puhelinnumerosi, niin voimme tarvittaessa olla yhteydessä.',
        'welcome' => 'Hei%s! 👋 Tervetuloa %s. Miten voimme auttaa?',
        'b_book' => 'Varaa aika', 'b_prices' => 'Hinnat ja ajat', 'b_human' => 'Puhu ihmisen kanssa',
        'pick_svc' => 'Valitse palvelu:', 'l_svc' => 'Valitse palvelu', 'sec_svc' => 'Palvelut',
        'pick_staff' => 'Kenen luona haluat ajan?', 'l_staff' => 'Valitse henkilö', 'sec_staff' => 'Henkilöt', 'anyone' => 'Kuka tahansa', 'anyone_d' => 'Ensimmäinen vapaa aika',
        'pick_day' => 'Valitse päivä (näytetään vain päivät, joilla on vapaita aikoja):', 'l_day' => 'Valitse päivä', 'sec_day' => 'Päivät', 'n_free' => '%d vapaata aikaa',
        'pick_time' => 'Vapaat ajat %s:', 'l_time' => 'Valitse aika', 'sec_time' => 'Ajat',
        'no_days' => 'Valitettavasti lähiaikoina ei ole vapaita aikoja. Ilmoitamme, kun aikoja vapautuu – tai voit pyytää ihmistä auttamaan.',
        'question' => 'Kiitos! Vielä yksi kysymys: %s',
        'def_question' => 'Onko jotain, mitä meidän pitää tietää etukäteen (esim. osoite tai lisätiedot)?',
        'summary' => "Tarkistetaan vielä:\n🛠 %s%s\n📅 %s klo %s\n💶 %s%s\n\nVahvistetaanko varaus?",
        'with' => ' (%s)', 'pay' => "\n💳 %s",
        'b_confirm' => 'Vahvista', 'b_change' => 'Vaihda aika',
        'booked' => "Varattu! ✅\nVaraus #%s\n🛠 %s%s\n📅 %s klo %s\n📍 %s\n\nLähetämme muistutuksen edellisenä päivänä.",
        'taken' => 'Hups, tuo aika ehti juuri mennä. Valitse toinen aika:',
        'moved' => "Siirretty! ✅\nVaraus #%s on nyt %s klo %s.",
        'reminder' => "Muistutus: %s huomenna %s klo %s.\nVahvistatko käynnin?",
        'b_ok' => 'Vahvistan', 'b_move' => 'Siirrä aikaa', 'b_cancel' => 'Peru varaus',
        'thanks_ok' => 'Kiitos, nähdään! 👍',
        'cancel_q' => 'Perutaanko varaus #%s (%s klo %s)?', 'b_yes_cancel' => 'Kyllä, peru', 'b_no' => 'Ei',
        'cancelled' => 'Varaus #%s on peruttu. Tervetuloa uudelleen! 🙂', 'kept' => 'Selvä, varaus pysyy ennallaan. 👍',
        'no_booking' => 'En löytänyt sinulle tulevia varauksia. Haluatko varata ajan?',
        'human' => 'Selvä! %s jatkaa keskustelua täällä mahdollisimman pian. 🙋',
        'prices' => "%s\n\n🕘 %s",
        'review' => "Kiitos, että valitsit %s! 🙏 Olisimme todella kiitollisia, jos jättäisit lyhyen arvion:\n%s",
        'followup' => 'Hei%s! Edellisestä käynnistä (%s) on kulunut jo jonkin aikaa. Varataanko uusi aika?',
        'b_rebook' => 'Varaa uusi aika',
        'owner_new' => "Uusi varaus #%s (%s)\n%s – %s\n%s klo %s\n%s",
        'days' => ['ma', 'ti', 'ke', 'to', 'pe', 'la', 'su'], 'free' => 'maksuton', 'min' => 'min',
    ],
    'sv' => [
        'ask_phone' => 'Skriv också ditt telefonnummer, så att vi kan kontakta dig vid behov.',
        'welcome' => 'Hej%s! 👋 Välkommen till %s. Hur kan vi hjälpa till?',
        'b_book' => 'Boka tid', 'b_prices' => 'Priser och tider', 'b_human' => 'Prata med en person',
        'pick_svc' => 'Välj tjänst:', 'l_svc' => 'Välj tjänst', 'sec_svc' => 'Tjänster',
        'pick_staff' => 'Hos vem vill du boka?', 'l_staff' => 'Välj person', 'sec_staff' => 'Personer', 'anyone' => 'Vem som helst', 'anyone_d' => 'Första lediga tid',
        'pick_day' => 'Välj dag (bara dagar med lediga tider visas):', 'l_day' => 'Välj dag', 'sec_day' => 'Dagar', 'n_free' => '%d lediga tider',
        'pick_time' => 'Lediga tider %s:', 'l_time' => 'Välj tid', 'sec_time' => 'Tider',
        'no_days' => 'Tyvärr finns inga lediga tider inom kort. Du kan be en person hjälpa dig.',
        'question' => 'Tack! En fråga till: %s',
        'def_question' => 'Finns det något vi behöver veta i förväg (t.ex. adress eller detaljer)?',
        'summary' => "Vi kollar en gång till:\n🛠 %s%s\n📅 %s kl. %s\n💶 %s%s\n\nSka vi bekräfta bokningen?",
        'with' => ' (%s)', 'pay' => "\n💳 %s",
        'b_confirm' => 'Bekräfta', 'b_change' => 'Byt tid',
        'booked' => "Bokat! ✅\nBokning #%s\n🛠 %s%s\n📅 %s kl. %s\n📍 %s\n\nVi skickar en påminnelse dagen innan.",
        'taken' => 'Oj, den tiden hann precis bli tagen. Välj en annan tid:',
        'moved' => "Flyttat! ✅\nBokning #%s är nu %s kl. %s.",
        'reminder' => "Påminnelse: %s i morgon %s kl. %s.\nBekräftar du besöket?",
        'b_ok' => 'Jag bekräftar', 'b_move' => 'Flytta tiden', 'b_cancel' => 'Avboka',
        'thanks_ok' => 'Tack, vi ses! 👍',
        'cancel_q' => 'Ska bokning #%s (%s kl. %s) avbokas?', 'b_yes_cancel' => 'Ja, avboka', 'b_no' => 'Nej',
        'cancelled' => 'Bokning #%s är avbokad. Välkommen åter! 🙂', 'kept' => 'Okej, bokningen gäller som tidigare. 👍',
        'no_booking' => 'Jag hittade inga kommande bokningar för dig. Vill du boka en tid?',
        'human' => 'Okej! %s fortsätter samtalet här så snart som möjligt. 🙋',
        'prices' => "%s\n\n🕘 %s",
        'review' => "Tack för att du valde %s! 🙏 Vi blir jätteglada för en kort recension:\n%s",
        'followup' => 'Hej%s! Det har gått en tid sedan senaste besöket (%s). Ska vi boka en ny tid?',
        'b_rebook' => 'Boka ny tid',
        'owner_new' => "Ny bokning #%s (%s)\n%s – %s\n%s kl. %s\n%s",
        'days' => ['mån', 'tis', 'ons', 'tors', 'fre', 'lör', 'sön'], 'free' => 'gratis', 'min' => 'min',
    ],
    'en' => [
        'ask_phone' => 'Please also add your phone number so we can contact you if needed.',
        'welcome' => 'Hi%s! 👋 Welcome to %s. How can we help?',
        'b_book' => 'Book a time', 'b_prices' => 'Prices & hours', 'b_human' => 'Talk to a person',
        'pick_svc' => 'Choose a service:', 'l_svc' => 'Choose service', 'sec_svc' => 'Services',
        'pick_staff' => 'Who would you like to book with?', 'l_staff' => 'Choose person', 'sec_staff' => 'Team', 'anyone' => 'Anyone', 'anyone_d' => 'First free time',
        'pick_day' => 'Choose a day (only days with free times are shown):', 'l_day' => 'Choose day', 'sec_day' => 'Days', 'n_free' => '%d free times',
        'pick_time' => 'Free times on %s:', 'l_time' => 'Choose time', 'sec_time' => 'Times',
        'no_days' => "Sorry, there are no free times soon. You can ask a person to help you.",
        'question' => 'Thanks! One more question: %s',
        'def_question' => 'Is there anything we should know beforehand (e.g. address or details)?',
        'summary' => "Let's double-check:\n🛠 %s%s\n📅 %s at %s\n💶 %s%s\n\nShall I confirm the booking?",
        'with' => ' (%s)', 'pay' => "\n💳 %s",
        'b_confirm' => 'Confirm', 'b_change' => 'Change time',
        'booked' => "You're booked! ✅\nBooking #%s\n🛠 %s%s\n📅 %s at %s\n📍 %s\n\nWe'll send a reminder the day before.",
        'taken' => 'Oops, that time was just taken. Please pick another:',
        'moved' => "Moved! ✅\nBooking #%s is now %s at %s.",
        'reminder' => "Reminder: %s tomorrow %s at %s.\nCan you confirm?",
        'b_ok' => 'Confirm', 'b_move' => 'Reschedule', 'b_cancel' => 'Cancel booking',
        'thanks_ok' => 'Thank you, see you! 👍',
        'cancel_q' => 'Cancel booking #%s (%s at %s)?', 'b_yes_cancel' => 'Yes, cancel', 'b_no' => 'No',
        'cancelled' => 'Booking #%s is cancelled. Welcome back any time! 🙂', 'kept' => 'Okay, your booking stays as it is. 👍',
        'no_booking' => "I couldn't find an upcoming booking for you. Would you like to book a time?",
        'human' => 'Sure! %s will continue the chat here as soon as possible. 🙋',
        'prices' => "%s\n\n🕘 %s",
        'review' => "Thank you for choosing %s! 🙏 We'd be grateful for a short review:\n%s",
        'followup' => "Hi%s! It's been a while since your last visit (%s). Shall we book the next one?",
        'b_rebook' => 'Book again',
        'owner_new' => "New booking #%s (%s)\n%s – %s\n%s at %s\n%s",
        'days' => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], 'free' => 'free', 'min' => 'min',
    ],
];

function at(string $lang, string $key): mixed
{
    return AGENT_TXT[$lang][$key] ?? AGENT_TXT['fi'][$key];
}

function cut(string $s, int $n): string
{
    return mb_strlen($s) <= $n ? $s : rtrim(mb_substr($s, 0, $n - 1)) . '…';
}

function hm(int $min, string $lang): string
{
    return intdiv($min, 60) . ($lang === 'en' ? ':' : '.') . str_pad((string) ($min % 60), 2, '0', STR_PAD_LEFT);
}

function day_label(string $date, string $lang): string
{
    $t = strtotime($date . ' 12:00');
    return at($lang, 'days')[(int) date('N', $t) - 1] . ' ' . date('j.n.', $t);
}

function hm_to_min(string $s, int $def): int
{
    return preg_match('/^(\d{1,2})[:.](\d{2})$/', trim($s), $m) ? (int) $m[1] * 60 + (int) $m[2] : $def;
}

// ---------- palvelut, henkilöt ja vapaat ajat ----------

function services(array $p): array
{
    $out = [];
    foreach ($p['book_services'] ?? [] as $s) {
        if (is_array($s) && trim((string) ($s['name'] ?? '')) !== '') {
            $out[] = ['name' => trim((string) $s['name']), 'price' => trim((string) ($s['price'] ?? '')),
                'dur' => max(15, min(600, (int) ($s['dur'] ?? 60))), 'repeat' => max(0, min(24, (int) ($s['repeat'] ?? 0)))];
        }
    }
    return array_slice($out, 0, 10);
}

function staff_list(array $p): array
{
    return array_slice(array_values(array_filter(array_map('trim', $p['staff'] ?? []), fn ($s) => $s !== '')), 0, 9);
}

/** Onko [start, start+dur) vapaa tälle henkilölle (null = ei henkilöitä) annettuna päivänä? */
function is_free(array $p, array $data, string $date, int $start, int $dur, ?string $staff, ?string $exclude = null): bool
{
    foreach ($p['busy'] ?? [] as $b) { // sovelluksen kalenterin omat merkinnät (ilman henkilöä = koskee kaikkia)
        $bs = $b['staff'] ?? null;
        if (($b['date'] ?? '') !== $date || ($bs !== null && $staff !== null && $bs !== $staff)) {
            continue;
        }
        if ($start < (int) $b['start'] + (int) $b['dur'] && (int) $b['start'] < $start + $dur) {
            return false;
        }
    }
    foreach ($data['bookings'] ?? [] as $bk) {
        if ($bk['status'] !== 'confirmed' || $bk['date'] !== $date || $bk['id'] === $exclude) {
            continue;
        }
        if ($staff !== null && $bk['staff'] !== null && $bk['staff'] !== $staff) {
            continue;
        }
        if ($start < $bk['start'] + $bk['dur'] && $bk['start'] < $start + $dur) {
            return false;
        }
    }
    return true;
}

/** Ensimmäinen vapaa henkilö (tai null, jos henkilöitä ei ole); false = ei vapaata. */
function free_staff(array $p, array $data, string $date, int $start, int $dur, string $want, ?string $exclude = null): string|null|false
{
    $staff = staff_list($p);
    if ($staff === []) {
        return is_free($p, $data, $date, $start, $dur, null, $exclude) ? null : false;
    }
    foreach ($want === '*' ? $staff : [$want] as $s) {
        if (is_free($p, $data, $date, $start, $dur, $s, $exclude)) {
            return $s;
        }
    }
    return false;
}

function slots(array $p, array $data, string $date, int $dur, string $want, ?string $exclude = null): array
{
    $days = $p['days'] ?? [0, 1, 2, 3, 4];
    if (!in_array((int) date('N', strtotime($date . ' 12:00')) - 1, array_map('intval', $days), true)) {
        return [];
    }
    $open = hm_to_min((string) ($p['open'] ?? '08:00'), 480);
    $close = hm_to_min((string) ($p['close'] ?? '17:00'), 1020);
    $earliest = time() + 2 * 3600;
    $out = [];
    for ($m = $open; $m + $dur <= $close; $m += 30) {
        if (strtotime($date) + $m * 60 < $earliest) {
            continue;
        }
        if (free_staff($p, $data, $date, $m, $dur, $want, $exclude) !== false) {
            $out[] = $m;
        }
    }
    return $out;
}

function free_days(array $p, array $data, int $dur, string $want, ?string $exclude = null): array
{
    $out = [];
    for ($i = 0; $i < 28 && count($out) < 10; $i++) {
        $date = date('Y-m-d', strtotime("+$i day"));
        $n = count(slots($p, $data, $date, $dur, $want, $exclude));
        if ($n > 0) {
            $out[$date] = $n;
        }
    }
    return $out;
}

// ---------- viestien lähetys ja tallennus ----------

/** Lähettää viestin asiakkaan kanavaan ja tallentaa sen keskusteluun (sovellus näyttää sen). */
function say(array $wa, string $to, string $text, array $buttons = [], ?array $list = null): bool
{
    $text = cut($text, 1024);
    $opts = $list !== null ? array_slice($list['rows'], 0, 10) : array_slice($buttons, 0, 3);
    $lang = (string) (wa_store(fn (array $d): array => $d)['threads'][$to]['lang'] ?? 'fi');
    $r = ch_send($wa, $to, $text, $opts, $list, $lang);
    if (!$r['ok']) {
        error_log('Opas agent: ' . $r['message']);
        return false;
    }
    $opts = array_map(fn ($o) => array_values(array_filter([(string) $o[0], (string) $o[1], isset($o[2]) && $o[2] !== '' ? (string) $o[2] : null], fn ($v) => $v !== null)), $opts);
    wa_store(function (array $d) use ($to, $r, $text, $opts): array {
        $d = wa_add_message($d, $to, null, array_filter([
            'id' => $r['id'], 'me' => true, 'ai' => true, 'text' => $text, 'ts' => time(), 'status' => 'sent',
            'buttons' => $opts ? array_map(fn ($o) => $o[1], $opts) : null, 'opts' => $opts ?: null,
        ], fn ($v) => $v !== null));
        $d['threads'][$to]['opts'] = $opts; // numerovastauksia varten (SMS, sähköposti)
        return $d;
    });
    return true;
}

/** Hyväksytty viestipohja (24 h ikkunan ulkopuolella). Painikkeiden payloadit annetaan lähetettäessä. */
function say_template(array $wa, array $config, string $kind, string $to, array $params, array $payloads = []): bool
{
    $tpl = $config['templates'][$kind] ?? null;
    if ($wa === [] || ch_of($to) !== 'wa' || !is_array($tpl) || trim((string) ($tpl['name'] ?? '')) === '') {
        return false;
    }
    $components = [['type' => 'body', 'parameters' => array_map(fn ($v) => ['type' => 'text', 'text' => (string) $v], $params)]];
    foreach ($payloads as $i => $pl) {
        $components[] = ['type' => 'button', 'sub_type' => 'quick_reply', 'index' => (string) $i, 'parameters' => [['type' => 'payload', 'payload' => $pl]]];
    }
    $r = wa_post($wa, $to, ['type' => 'template', 'template' => [
        'name' => (string) $tpl['name'], 'language' => ['code' => (string) ($tpl['lang'] ?? 'fi')], 'components' => $components,
    ]]);
    if ($r['ok']) {
        wa_store(fn (array $d): array => wa_add_message($d, $to, null, [
            'id' => $r['id'], 'me' => true, 'ai' => true, 'text' => '[' . $kind . '] ' . implode(' · ', $params), 'ts' => time(), 'status' => 'sent',
        ]));
    }
    return $r['ok'];
}

function thread_set(string $from, callable $fn): array
{
    $out = [];
    wa_store(function (array $d) use ($from, $fn, &$out): array {
        $t = $d['threads'][$from] ?? null;
        if ($t !== null) {
            $d = $fn($d, $t);
        }
        $out = $d;
        return $d;
    });
    return $out;
}

function set_flow(string $from, ?array $flow, array $extra = []): void
{
    thread_set($from, function (array $d, array $t) use ($from, $flow, $extra): array {
        $t['flow'] = $flow;
        $d['threads'][$from] = array_merge($t, $extra);
        return $d;
    });
}

function upcoming(array $data, string $from): array
{
    $now = date('Y-m-d H:i');
    return array_values(array_filter($data['bookings'] ?? [], fn ($b) => $b['thread'] === $from && $b['status'] === 'confirmed'
        && $b['date'] . ' ' . sprintf('%02d:%02d', intdiv($b['start'], 60), $b['start'] % 60) >= $now));
}

function find_booking(array $data, string $id): ?array
{
    foreach ($data['bookings'] ?? [] as $b) {
        if ($b['id'] === $id) {
            return $b;
        }
    }
    return null;
}

// ---------- vaiheet ----------

function show_menu(array $wa, array $p, string $to, string $lang, string $text): void
{
    say($wa, $to, $text, [['m:book', at($lang, 'b_book')], ['m:prices', at($lang, 'b_prices')], ['m:human', at($lang, 'b_human')]]);
}

function show_services(array $wa, array $p, string $to, string $lang, string $intro = ''): void
{
    $svc = services($p);
    if (count($svc) === 1) {
        start_service($wa, $p, $to, $lang, 0, null);
        return;
    }
    $rows = [];
    foreach ($svc as $i => $s) {
        $rows[] = ['s:' . $i, $s['name'], trim(($s['price'] !== '' ? $s['price'] . ' · ' : '') . $s['dur'] . ' ' . at($lang, 'min'))];
    }
    set_flow($to, ['step' => 'service']);
    say($wa, $to, trim($intro . "\n\n" . at($lang, 'pick_svc')), [], ['button' => at($lang, 'l_svc'), 'title' => at($lang, 'sec_svc'), 'rows' => $rows]);
}

function start_service(array $wa, array $p, string $to, string $lang, int $svc, ?string $resched): void
{
    $staff = staff_list($p);
    if ($staff !== [] && $resched === null) {
        set_flow($to, ['step' => 'staff', 'svc' => $svc]);
        $rows = [['p:*', at($lang, 'anyone'), at($lang, 'anyone_d')]];
        foreach ($staff as $i => $s) {
            $rows[] = ['p:' . $i, $s, ''];
        }
        say($wa, $to, at($lang, 'pick_staff'), [], ['button' => at($lang, 'l_staff'), 'title' => at($lang, 'sec_staff'), 'rows' => $rows]);
        return;
    }
    show_days($wa, $p, $to, $lang, ['step' => 'day', 'svc' => $svc, 'staff' => '*', 'resched' => $resched]);
}

function show_days(array $wa, array $p, string $to, string $lang, array $flow, string $intro = ''): void
{
    $data = wa_store(fn (array $d): array => $d);
    $svc = services($p)[$flow['svc']] ?? null;
    if ($svc === null) {
        show_services($wa, $p, $to, $lang);
        return;
    }
    $days = free_days($p, $data, $svc['dur'], $flow['staff'] ?? '*', $flow['resched'] ?? null);
    if ($days === []) {
        set_flow($to, null);
        say($wa, $to, at($lang, 'no_days'), [['m:human', at($lang, 'b_human')]]);
        return;
    }
    $flow['step'] = 'day';
    set_flow($to, $flow);
    $rows = [];
    foreach ($days as $date => $n) {
        $rows[] = ['d:' . $date, day_label($date, $lang), sprintf(at($lang, 'n_free'), $n)];
    }
    say($wa, $to, trim($intro . "\n\n" . at($lang, 'pick_day')), [], ['button' => at($lang, 'l_day'), 'title' => at($lang, 'sec_day'), 'rows' => $rows]);
}

function show_times(array $wa, array $p, string $to, string $lang, array $flow, string $date, string $intro = ''): void
{
    $data = wa_store(fn (array $d): array => $d);
    $svc = services($p)[$flow['svc']] ?? null;
    $all = $svc ? slots($p, $data, $date, $svc['dur'], $flow['staff'] ?? '*', $flow['resched'] ?? null) : [];
    if ($all === []) {
        show_days($wa, $p, $to, $lang, $flow, at($lang, 'taken'));
        return;
    }
    // Enintään 10 aikaa tasaisesti päivän mittaan
    $pick = count($all) <= 10 ? $all : array_values(array_map(fn ($i) => $all[(int) round($i * (count($all) - 1) / 9)], range(0, 9)));
    $flow['step'] = 'time';
    $flow['date'] = $date;
    set_flow($to, $flow);
    $rows = array_map(fn ($m) => ['t:' . $date . ':' . $m, hm($m, $lang), ''], array_unique($pick));
    say($wa, $to, trim($intro . "\n\n" . sprintf(at($lang, 'pick_time'), day_label($date, $lang))), [], ['button' => at($lang, 'l_time'), 'title' => at($lang, 'sec_time'), 'rows' => array_values($rows)]);
}

function show_summary(array $wa, array $p, string $to, string $lang, array $flow): void
{
    $svc = services($p)[$flow['svc']];
    $staff = ($flow['staff'] ?? '*') !== '*' ? sprintf(at($lang, 'with'), $flow['staff']) : '';
    $pay = trim((string) ($p['payment'] ?? '')) !== '' ? sprintf(at($lang, 'pay'), $p['payment']) : '';
    say($wa, $to, sprintf(at($lang, 'summary'), $svc['name'], $staff, day_label($flow['date'], $lang), hm($flow['start'], $lang),
        $svc['price'] !== '' ? $svc['price'] : '–', $pay), [['c:ok', at($lang, 'b_confirm')], ['c:time', at($lang, 'b_change')]]);
}

function confirm_booking(array $wa, array $config, array $p, string $to, string $lang, array $flow, string $name): void
{
    $svc = services($p)[$flow['svc']] ?? null;
    $booking = null;
    $resched = $flow['resched'] ?? null;
    if ($svc !== null) {
        // Varataan lukittuna: kaksi asiakasta ei voi saada samaa aikaa.
        wa_store(function (array $d) use ($p, $flow, $svc, $to, $name, $lang, $resched, &$booking): array {
            $staff = free_staff($p, $d, $flow['date'], $flow['start'], $svc['dur'], $flow['staff'] ?? '*', $resched);
            if ($staff === false) {
                return $d;
            }
            if ($resched !== null) {
                foreach ($d['bookings'] as &$b) {
                    if ($b['id'] === $resched) {
                        $b['date'] = $flow['date'];
                        $b['start'] = $flow['start'];
                        $b['staff'] = $staff ?? $b['staff'];
                        $b['reminded'] = null;
                        $b['moved'] = time();
                        $booking = $b;
                    }
                }
                unset($b);
            } else {
                $d['seq'] = (int) ($d['seq'] ?? 100) + 1;
                $booking = [
                    'id' => (string) $d['seq'], 'thread' => $to, 'name' => $name, 'phone' => ch_contact($to), 'channel' => ch_of($to),
                    'svc' => $flow['svc'], 'svc_name' => $svc['name'], 'price' => $svc['price'], 'repeat' => $svc['repeat'],
                    'staff' => $staff, 'date' => $flow['date'], 'start' => $flow['start'], 'dur' => $svc['dur'],
                    'note' => (string) ($flow['note'] ?? ''), 'status' => 'confirmed', 'lang' => $lang, 'created' => time(),
                    'reminded' => null, 'reviewed' => null, 'followed' => null,
                ];
                $d['bookings'][] = $booking;
                $d['bookings'] = array_slice($d['bookings'], -2000);
            }
            if ($booking !== null && isset($d['threads'][$to])) {
                $d['threads'][$to]['flow'] = null;
            }
            return $d;
        });
    }
    if ($booking === null) {
        show_days($wa, $p, $to, $lang, $flow, at($lang, 'taken'));
        return;
    }
    if ($resched !== null) {
        say($wa, $to, sprintf(at($lang, 'moved'), $booking['id'], day_label($booking['date'], $lang), hm($booking['start'], $lang)));
        return;
    }
    $staff = $booking['staff'] !== null ? sprintf(at($lang, 'with'), $booking['staff']) : '';
    say($wa, $to, sprintf(at($lang, 'booked'), $booking['id'], $booking['svc_name'], $staff, day_label($booking['date'], $lang),
        hm($booking['start'], $lang), $p['name'] ?: ''));
    notify_owner($wa, $p, $to, sprintf(at('fi', 'owner_new'), $booking['id'], CH_NAMES[ch_of($to)], $booking['svc_name'], $name ?: ch_contact($to),
        day_label($booking['date'], 'fi'), hm($booking['start'], 'fi'), $booking['note']));
}

const CH_NAMES = ['wa' => 'WhatsApp', 'web' => 'verkkosivu', 'mail' => 'sähköposti', 'fb' => 'Messenger', 'ig' => 'Instagram', 'sms' => 'SMS'];

/** Ilmoitus omistajalle: WhatsAppiin (jos omistaja on kirjoittanut yritysnumeroon 24 h sisällä) ja/tai sähköpostiin. */
function notify_owner(array $wa, array $p, string $from, string $text): void
{
    if ($wa !== [] && !empty($p['owner_phone']) && $p['owner_phone'] !== $from) {
        wa_send($wa, $p['owner_phone'], $text);
    }
    $m = mail_cfg();
    if ($m !== null && $m['owner_copy'] !== '') {
        mail_send('', $m['owner_copy'], $text, 'Opas: ' . strtok($text, "\n"));
    }
}

function handoff(array $wa, array $p, string $to, string $lang): void
{
    set_flow($to, null, ['handoff' => time()]);
    say($wa, $to, sprintf(at($lang, 'human'), $p['owner'] ?: ($p['name'] ?: '')));
}

function prices_text(array $p, string $lang): string
{
    $lines = array_map(fn ($s) => '• ' . $s['name'] . ($s['price'] !== '' ? ' – ' . $s['price'] : ''), services($p));
    return sprintf(at($lang, 'prices'), implode("\n", $lines) ?: trim((string) ($p['services_text'] ?? '')), $p['hours'] ?? '');
}

// ---------- pääkäsittelijä ----------

/**
 * Käsittelee yhden asiakkaan viestin. $replyId = painikkeen/listan tunniste, jos asiakas valitsi vaihtoehdon.
 */
function agent_handle(array $config, array $wa, array $p, string $from, string $msgId, ?string $replyId, string $name): void
{
    if ($from === '' || ($from === ($p['owner_phone'] ?? '') && ch_of($from) === 'wa')) {
        return;
    }
    $perDay = (int) ($config['auto_reply_per_day'] ?? 300);
    $thread = null;
    // Varataan käsittelyvuoro lukittuna: ei kahta vastausta samaan viestiin, ja suojarajat silmukoita vastaan.
    wa_store(function (array $d) use ($from, $msgId, $perDay, &$thread): array {
        $t = $d['threads'][$from] ?? null;
        if ($t === null || ($t['agent_seen'] ?? '') === $msgId) {
            return $d;
        }
        $last = end($t['msgs']);
        if (!is_array($last) || !empty($last['me']) || $last['id'] !== $msgId) {
            return $d; // uudempi viesti tuli tai joku jo vastasi
        }
        $now = time();
        $aiThread = 0;
        $aiDay = 0;
        foreach ($d['threads'] as $id => $x) {
            foreach ($x['msgs'] as $m) {
                if (!empty($m['ai']) && $m['ts'] > $now - 86400) {
                    $aiDay++;
                    $aiThread += ((string) $id === $from && $m['ts'] > $now - 3600) ? 1 : 0;
                }
            }
        }
        if ($aiThread >= 40 || $aiDay >= $perDay) {
            return $d;
        }
        $t['agent_seen'] = $msgId;
        $d['threads'][$from] = $t;
        $thread = $t;
        return $d;
    });
    if ($thread === null) {
        return;
    }
    $lang = (string) ($thread['lang'] ?? 'fi');
    $flow = $thread['flow'] ?? null;
    $name = $name !== '' ? $name : (string) ($thread['name'] ?? '');
    // Kanavat ilman painikkeita: asiakas vastaa numerolla tai vaihtoehdon nimellä.
    if (($replyId === null || $replyId === '') && ($pick = ch_pick($thread, (string) (end($thread['msgs'])['text'] ?? ''))) !== null) {
        $replyId = $pick;
    }
    $handoff = isset($thread['handoff']) && time() - (int) $thread['handoff'] < 86400;
    $ownerChatting = isset($thread['owner_ts']) && time() - (int) $thread['owner_ts'] < 12 * 3600;

    if ($replyId !== null && $replyId !== '') {
        agent_choice($wa, $config, $p, $from, $lang, $flow, $replyId, $name);
        return;
    }
    if ($handoff || $ownerChatting) {
        return; // ihminen hoitaa keskustelun
    }
    if (is_array($flow) && ($flow['step'] ?? '') === 'details') {
        $flow['note'] = mb_substr(end($thread['msgs'])['text'] ?? '', 0, 1000);
        $flow['step'] = 'confirm';
        set_flow($from, $flow);
        show_summary($wa, $p, $from, $lang, $flow);
        return;
    }
    agent_free_text($wa, $config, $p, $from, $thread, $name);
}

function agent_choice(array $wa, array $config, array $p, string $to, string $lang, ?array $flow, string $id, string $name): void
{
    $flow = is_array($flow) ? $flow : [];
    $parts = explode(':', $id);
    switch ($parts[0]) {
        case 'm':
            if ($parts[1] === 'book') {
                show_services($wa, $p, $to, $lang);
            } elseif ($parts[1] === 'prices') {
                say($wa, $to, prices_text($p, $lang), [['m:book', at($lang, 'b_book')], ['m:human', at($lang, 'b_human')]]);
            } else {
                handoff($wa, $p, $to, $lang);
            }
            return;
        case 's':
            start_service($wa, $p, $to, $lang, (int) ($parts[1] ?? 0), null);
            return;
        case 'p':
            $staff = staff_list($p);
            $flow['staff'] = ($parts[1] ?? '*') === '*' ? '*' : ($staff[(int) $parts[1]] ?? '*');
            show_days($wa, $p, $to, $lang, $flow);
            return;
        case 'd':
            if (!isset($flow['svc'])) {
                show_services($wa, $p, $to, $lang);
                return;
            }
            show_times($wa, $p, $to, $lang, $flow, (string) ($parts[1] ?? ''));
            return;
        case 't':
            if (!isset($flow['svc'])) {
                show_services($wa, $p, $to, $lang);
                return;
            }
            $flow['date'] = (string) ($parts[1] ?? '');
            $flow['start'] = (int) ($parts[2] ?? 0);
            if (!empty($flow['resched'])) {
                confirm_booking($wa, $config, $p, $to, $lang, $flow, $name);
                return;
            }
            $flow['step'] = 'details';
            set_flow($to, $flow);
            $q = trim((string) ($p['question'] ?? ''));
            // Verkkosivun chatista ei saada puhelinnumeroa: kysytään se samalla.
            say($wa, $to, sprintf(at($lang, 'question'), $q !== '' ? $q : at($lang, 'def_question')) . (ch_of($to) === 'web' ? "\n" . at($lang, 'ask_phone') : ''));
            return;
        case 'c':
            if (($parts[1] ?? '') === 'ok' && isset($flow['svc'], $flow['date'], $flow['start'])) {
                confirm_booking($wa, $config, $p, $to, $lang, $flow, $name);
            } elseif (isset($flow['svc'])) {
                show_days($wa, $p, $to, $lang, $flow);
            } else {
                show_services($wa, $p, $to, $lang);
            }
            return;
        case 'r':
        case 'x':
            $data = wa_store(fn (array $d): array => $d);
            $b = find_booking($data, (string) ($parts[2] ?? ''));
            if ($b === null || $b['thread'] !== $to || $b['status'] !== 'confirmed') {
                say($wa, $to, at($lang, 'no_booking'), [['m:book', at($lang, 'b_book')]]);
                return;
            }
            $act = $parts[0] . ':' . $parts[1];
            if ($act === 'r:ok') {
                update_booking($b['id'], ['customer_ok' => time()]);
                say($wa, $to, at($lang, 'thanks_ok'));
            } elseif ($act === 'r:move') {
                show_days($wa, $p, $to, $lang, ['svc' => $b['svc'], 'staff' => $b['staff'] ?? '*', 'resched' => $b['id']]);
            } elseif ($act === 'r:cancel') {
                say($wa, $to, sprintf(at($lang, 'cancel_q'), $b['id'], day_label($b['date'], $lang), hm($b['start'], $lang)),
                    [['x:yes:' . $b['id'], at($lang, 'b_yes_cancel')], ['x:no:' . $b['id'], at($lang, 'b_no')]]);
            } elseif ($act === 'x:yes') {
                update_booking($b['id'], ['status' => 'cancelled', 'cancelled' => time()]);
                say($wa, $to, sprintf(at($lang, 'cancelled'), $b['id']));
            } else {
                say($wa, $to, at($lang, 'kept'));
            }
            return;
        case 'f':
            start_service($wa, $p, $to, $lang, (int) ($parts[2] ?? 0), null);
            return;
    }
    agent_free_text($wa, $config, $p, $to, wa_store(fn (array $d): array => $d)['threads'][$to] ?? [], $name);
}

function update_booking(string $id, array $fields): void
{
    wa_store(function (array $d) use ($id, $fields): array {
        foreach ($d['bookings'] ?? [] as $i => $b) {
            if ($b['id'] === $id) {
                $d['bookings'][$i] = array_merge($b, $fields);
            }
        }
        return $d;
    });
}

/** Vapaa teksti: Claude vastaa ja päättää seuraavan askeleen (JSON-muodossa). */
function agent_free_text(array $wa, array $config, array $p, string $to, array $thread, string $name): void
{
    if ($thread === []) {
        return;
    }
    $data = wa_store(fn (array $d): array => $d);
    $mine = upcoming($data, $to);
    $schema = [
        'type' => 'object',
        'properties' => [
            'lang' => ['type' => 'string', 'enum' => ['fi', 'sv', 'en']],
            'action' => ['type' => 'string', 'enum' => ['menu', 'book', 'reschedule', 'cancel', 'human', 'answer', 'no_reply']],
            'reply' => ['type' => 'string'],
        ],
        'required' => ['lang', 'action', 'reply'],
        'additionalProperties' => false,
    ];
    $raw = claude_complete($config, agent_system($p, $mine, ch_of($to)), agent_prompt($p, $thread, ch_of($to)), (string) ($config['auto_reply_effort'] ?? 'low'), 4000, $schema);
    $out = $raw !== null ? json_decode($raw, true) : null;
    if (!is_array($out)) {
        return;
    }
    $lang = in_array($out['lang'] ?? '', ['fi', 'sv', 'en'], true) ? $out['lang'] : 'fi';
    thread_set($to, function (array $d, array $t) use ($to, $lang): array {
        $d['threads'][$to]['lang'] = $lang;
        return $d;
    });
    $reply = trim((string) ($out['reply'] ?? ''));
    $first = $name !== '' ? ' ' . explode(' ', $name)[0] : '';
    switch ($out['action'] ?? 'answer') {
        case 'no_reply':
            return;
        case 'menu':
            show_menu($wa, $p, $to, $lang, $reply !== '' ? $reply : sprintf(at($lang, 'welcome'), $first, $p['name'] ?: ''));
            return;
        case 'book':
            show_services($wa, $p, $to, $lang, $reply);
            return;
        case 'human':
            handoff($wa, $p, $to, $lang);
            return;
        case 'reschedule':
        case 'cancel':
            if ($mine === []) {
                say($wa, $to, at($lang, 'no_booking'), [['m:book', at($lang, 'b_book')]]);
                return;
            }
            $b = $mine[0];
            if ($out['action'] === 'reschedule') {
                show_days($wa, $p, $to, $lang, ['svc' => $b['svc'], 'staff' => $b['staff'] ?? '*', 'resched' => $b['id']], $reply);
            } else {
                say($wa, $to, sprintf(at($lang, 'cancel_q'), $b['id'], day_label($b['date'], $lang), hm($b['start'], $lang)),
                    [['x:yes:' . $b['id'], at($lang, 'b_yes_cancel')], ['x:no:' . $b['id'], at($lang, 'b_no')]]);
            }
            return;
        default:
            if ($reply !== '') {
                say($wa, $to, $reply, [['m:book', at($lang, 'b_book')], ['m:human', at($lang, 'b_human')]]);
            }
    }
}

function agent_system(array $p, array $mine, string $ch = 'wa'): string
{
    $channel = ['wa' => 'WhatsApp', 'web' => 'the chat on the company website', 'mail' => 'email', 'fb' => 'Facebook Messenger', 'ig' => 'Instagram direct messages', 'sms' => 'SMS'][$ch] ?? 'chat';
    $style = match ($ch) {
        'mail' => 'email style: start with a short greeting, max 5 sentences, end with the company name, no Markdown',
        'sms' => 'SMS style: very short (max 2 sentences), no Markdown, no emoji',
        default => 'chat style, short (max 3 sentences), no Markdown, at most one emoji',
    };
    $name = $p['name'] ?: 'the company';
    $owner = $p['owner'] ?: 'the team';
    $svc = implode("\n", array_map(fn ($s) => '- ' . $s['name'] . ($s['price'] !== '' ? ': ' . $s['price'] : '') . ' (' . $s['dur'] . ' min)', services($p)));
    $staff = staff_list($p) ? implode(', ', staff_list($p)) : '–';
    $bk = $mine ? implode('; ', array_map(fn ($b) => '#' . $b['id'] . ' ' . $b['svc_name'] . ' ' . $b['date'] . ' ' . hm($b['start'], 'en'), $mine)) : 'none';
    return <<<TXT
You are "Opas", the AI agent of {$name} ({$p['type']}), a business in Finland. You answer customers on the company's behalf and help them book. This customer is writing via {$channel}.

What you know:
- Opening hours: {$p['hours']}
- Bookable services:
{$svc}
- Other services and prices:
{$p['services_text']}
- Notes: {$p['notes']}
- Team: {$staff}. Contact person: {$owner}
- Payment: {$p['payment']}
- This customer's upcoming bookings: {$bk}

Return JSON with:
- lang: the customer's language (fi, sv or en)
- action:
  - "menu": a greeting or an unclear first message. reply = a short warm welcome in the customer's language (buttons Book / Prices / Talk to a person are added automatically).
  - "book": the customer wants to book or asks about free times. reply = one short sentence (a list of services follows automatically; never list times yourself).
  - "reschedule" / "cancel": they want to move or cancel an existing booking. reply = one short sentence.
  - "human": they ask for a person, or it is a complaint, an invoice question or anything sensitive. reply can be empty.
  - "answer": a question you can answer from the information above. reply = the answer (buttons to book or talk to a person are added).
  - "no_reply": nothing to answer (only thanks, an emoji, or the chat is finished).
- reply: {$style}.

Rules: use only the information above; never invent prices, discounts, free times or promises; quote prices as written. Do not pretend to be a person; if asked, you are Opas, {$name}'s AI assistant.
TXT;
}

function agent_prompt(array $p, array $t, string $ch = 'wa'): string
{
    $biz = $p['name'] ?: 'Company';
    $who = ($t['name'] ?? '') ?: 'Customer';
    $lines = [];
    foreach (array_slice($t['msgs'] ?? [], -16) as $m) {
        $lines[] = ($m['me'] ? $biz . (!empty($m['ai']) ? ' (Opas)' : '') : $who) . ' [' . date('j.n. H:i', (int) $m['ts']) . ']: ' . $m['text'];
    }
    return (CH_NAMES[$ch] ?? 'Chat') . " conversation (oldest first):\n" . implode("\n", $lines) . "\n\nDecide the next step for the customer's latest message.";
}

// ---------- ajastetut: muistutus, arvostelu, uusi käynti ----------

/** Ajetaan cron.php:stä tai korkeintaan 10 min välein sovelluksen / webhookin yhteydessä. */
function agent_cron(array $config, array $wa, array $p, bool $force = false): array
{
    $stamp = dirname(wa_data_file()) . '/cron.json';
    $last = is_file($stamp) ? (int) file_get_contents($stamp) : 0;
    if (!$force && time() - $last < 600) {
        return ['skipped' => true];
    }
    file_put_contents($stamp, (string) time(), LOCK_EX);
    $done = ['reminders' => 0, 'reviews' => 0, 'followups' => 0, 'no_window' => 0];
    if (empty($p['auto_reply'])) {
        return $done;
    }
    $data = wa_store(fn (array $d): array => $d);
    $now = time();
    foreach ($data['bookings'] ?? [] as $b) {
        if ($b['status'] !== 'confirmed') {
            continue;
        }
        $t = $data['threads'][$b['thread']] ?? [];
        $open = ch_window_open($b['thread'], $t, 23); // WhatsApp / Messenger / Instagram: 24 h ikkuna
        $lang = (string) ($b['lang'] ?? 'fi');
        $start = strtotime($b['date']) + $b['start'] * 60;
        $end = $start + $b['dur'] * 60;
        $first = $b['name'] !== '' ? ' ' . explode(' ', $b['name'])[0] : '';

        // 1) Muistutus noin vuorokautta ennen
        if ($b['reminded'] === null && $start - $now <= 26 * 3600 && $start - $now > 2 * 3600) {
            $text = sprintf(at($lang, 'reminder'), $b['svc_name'], day_label($b['date'], $lang), hm($b['start'], $lang));
            $ids = ['r:ok:' . $b['id'], 'r:move:' . $b['id'], 'r:cancel:' . $b['id']];
            $ok = $open
                ? say($wa, $b['thread'], $text, [[$ids[0], at($lang, 'b_ok')], [$ids[1], at($lang, 'b_move')], [$ids[2], at($lang, 'b_cancel')]])
                : say_template($wa, $config, 'reminder', $b['thread'], [$b['name'] ?: '-', $b['svc_name'], day_label($b['date'], $lang) . ' ' . hm($b['start'], $lang)], $ids);
            update_booking($b['id'], ['reminded' => $ok ? $now : 'no_window']);
            $ok ? $done['reminders']++ : $done['no_window']++;
        }
        // 2) Kiitos ja arvostelupyyntö pari tuntia käynnin jälkeen
        $review = trim((string) ($p['review_url'] ?? ''));
        if ($review !== '' && $b['reviewed'] === null && $now >= $end + 2 * 3600 && $now < $end + 3 * 86400) {
            $ok = $open
                ? say($wa, $b['thread'], sprintf(at($lang, 'review'), $p['name'] ?: '', $review))
                : say_template($wa, $config, 'review', $b['thread'], [$b['name'] ?: '-']);
            update_booking($b['id'], ['reviewed' => $ok ? $now : 'no_window']);
            $ok ? $done['reviews']++ : $done['no_window']++;
        }
        // 3) Kutsu uudelle käynnille (palvelun toistoväli kuukausina)
        $rep = (int) ($b['repeat'] ?? 0);
        if ($rep > 0 && $b['followed'] === null && $now >= strtotime('+' . $rep . ' months', $start)) {
            $later = array_filter($data['bookings'], fn ($x) => $x['thread'] === $b['thread'] && $x['svc_name'] === $b['svc_name'] && $x['created'] > $b['created'] && $x['status'] === 'confirmed');
            if ($later === []) {
                $ok = $open
                    ? say($wa, $b['thread'], sprintf(at($lang, 'followup'), $first, $b['svc_name']), [['f:book:' . $b['svc'], at($lang, 'b_rebook')]])
                    : say_template($wa, $config, 'followup', $b['thread'], [$b['name'] ?: '-', $b['svc_name']], ['f:book:' . $b['svc']]);
                update_booking($b['id'], ['followed' => $ok ? $now : 'no_window']);
                $ok ? $done['followups']++ : $done['no_window']++;
            } else {
                update_booking($b['id'], ['followed' => 'rebooked']);
            }
        }
    }
    return $done;
}
