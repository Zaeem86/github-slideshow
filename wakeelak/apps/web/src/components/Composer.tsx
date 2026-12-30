"use client";
import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { LOCALE_NAMES, LOCALES, type Locale } from "@wakeelak/i18n";
import { composeAction, sendEmailAction, type ComposeState } from "@/app/actions/voice";
import { CopyButton } from "./CopyButton";
import { useI18n } from "./I18n";
import { VoiceInput } from "./VoiceInput";

type Props = {
  language: Locale;
  server: boolean;
  /** A connected mailbox this member may send from */
  mailbox: string | null;
  contacts: { name: string | null; email: string | null }[];
};

/** Submits to a server action without React clearing the fields. */
const submit = (run: (form: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const data = new FormData(e.currentTarget);
  startTransition(() => run(data));
};

export function Composer({ language, server, mailbox, contacts }: Props) {
  const { t } = useI18n();
  const [state, compose, writing] = useActionState<ComposeState, FormData>(composeAction, null);
  return (
    <>
      <section className="card" style={{ maxWidth: 720 }} id="ask">
        <form onSubmit={submit(compose)}>
          <div className="inline">
            <label>{t("vo.kind")}
              <select id="vo-kind" name="kind" defaultValue="email">
                <option value="email">{t("vo.kind.email")}</option>
                <option value="message">{t("vo.kind.message")}</option>
              </select>
            </label>
            <label>{t("vo.language")}
              <select id="vo-language" name="language" defaultValue={language}>
                {LOCALES.map((l) => <option key={l} value={l}>{LOCALE_NAMES[l]}</option>)}
              </select>
            </label>
          </div>
          <label>{t("vo.instruction")}<span className="hint">{t("vo.example")}</span>
            <textarea id="vo-instruction" name="instruction" required maxLength={2000} style={{ minHeight: 100 }} dir="auto" />
          </label>
          <VoiceInput target="vo-instruction" server={server} />
          {state?.error && <p className="msg err" role="alert">{state.error}</p>}
          <button type="submit" className="btn" disabled={writing}>{writing ? t("vo.writing") : t("vo.write")}</button>
        </form>
      </section>
      {state?.draft && !writing && <Draft key={state.draft.id} draft={state.draft} mailbox={mailbox} contacts={contacts} />}
    </>
  );
}

function Draft({ draft, mailbox, contacts }: { draft: NonNullable<NonNullable<ComposeState>["draft"]>; mailbox: string | null; contacts: Props["contacts"] }) {
  const { t } = useI18n();
  const [to, setTo] = useState(draft.to);
  const [phone, setPhone] = useState(draft.phone);
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [state, send, sending] = useActionState(sendEmailAction, null);
  const email = draft.kind === "email";
  // wa.me wants the country code and digits only; without a number WhatsApp asks whom to send to
  const digits = phone.replace(/\D/g, "").replace(/^00/, "");
  const local = digits.startsWith("0");
  const whatsapp = `https://wa.me/${local ? "" : digits}?text=${encodeURIComponent(body)}`;
  const mailto = `mailto:${encodeURIComponent(to).replace("%40", "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <section className="card" style={{ maxWidth: 720 }} id="draft">
      <h2>{t("vo.draft")}</h2>
      <p className="hint" style={{ marginTop: 0 }}>{t("vo.check")}</p>
      <form onSubmit={submit(send)}>
        {email ? (
          <>
            <label>{t("vo.to")}
              <input id="vo-to" name="to" type="email" required dir="ltr" list="vo-contacts" autoComplete="off" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <datalist id="vo-contacts">{contacts.map((c) => <option key={c.email} value={c.email!}>{c.name}</option>)}</datalist>
            <label>{t("vo.subject")}<input id="vo-subject" name="subject" required maxLength={200} dir="auto" value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
          </>
        ) : (
          <label>{t("vo.phone")}<span className="hint">{t("vo.phoneHint")}</span>
            <input id="vo-phone" type="tel" dir="ltr" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
        )}
        <label>{t("vo.text")}<textarea id="vo-body" name="body" required maxLength={5000} style={{ minHeight: 180 }} dir="auto" value={body} onChange={(e) => setBody(e.target.value)} /></label>
        {state?.error && <p className="msg err" role="alert">{state.error}</p>}
        {state?.ok && <p className="msg ok" role="status">{state.ok}</p>}
        <div className="inline">
          {email && mailbox && !state?.ok && <button type="submit" className="btn" disabled={sending}>{sending ? t("inbox.sending") : t("vo.send")}</button>}
          {email
            ? <a className="btn ghost" href={mailto}>{t("vo.openMail")}</a>
            : <a className="btn" href={whatsapp} target="_blank" rel="noopener noreferrer">{t("vo.openWhatsapp")}</a>}
          <CopyButton text={email && subject ? `${subject}\n\n${body}` : body} label={t("vo.copy")} />
        </div>
        {email && mailbox && <p className="hint">{t("vo.from", { address: mailbox })}</p>}
        {email && !mailbox && <p className="hint">{t("vo.noMailbox")} <Link href="/dashboard/email">{t("eml.nav")}</Link></p>}
      </form>
    </section>
  );
}
