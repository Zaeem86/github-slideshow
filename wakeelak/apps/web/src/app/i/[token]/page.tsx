import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { localDate } from "@wakeelak/agent";
import { dirOf, MESSAGES, toLocale, translator } from "@wakeelak/i18n";
import { publicClaimAction } from "@/app/actions/invoices";
import { ActionForm } from "@/components/ActionForm";
import { I18nProvider } from "@/components/I18n";
import { LegalLinks } from "@/components/LegalLinks";
import { publicInvoice } from "@/lib/data/invoices";
import { formatter } from "@/lib/format";

// The link is secret: no indexing, and no Referer sent to external payment sites
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const inv = /^[0-9a-f]{64}$/.test(token) ? await publicInvoice(token) : null;
  const t = translator(toLocale(inv?.locale));
  return { title: t("pub.metaTitle"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

/** Customer-facing: always in the business's customer language, whatever the visitor's settings. */
export default async function PublicInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[0-9a-f]{64}$/.test(token)) notFound();
  const inv = await publicInvoice(token);
  if (!inv) notFound();
  const locale = toLocale(inv.locale);
  const t = translator(locale);
  const { date, money } = formatter(locale);
  const now = new Date();
  const tz = inv.timezone;
  const overdue = inv.status === "open" && inv.dueDate < now;
  const dueToday = localDate(inv.dueDate, tz) === localDate(now, tz);

  return (
    <I18nProvider locale={locale} messages={MESSAGES[locale]}>
      <main className="pubinv" lang={locale} dir={dirOf(locale)}>
        <article className="card">
          <header>
            <span className="small mute">{inv.business}</span>
            <h1>{t("pub.title", { number: inv.number })}</h1>
            {inv.customer && <p className="mute" style={{ margin: 0 }}>{t("pub.to", { name: inv.customer })}</p>}
          </header>

          <div className="amount">
            <span>{t("inv.colAmount")}</span>
            <b>{money(inv.amountMinor, inv.currency)}</b>
            <small className={overdue ? "late" : undefined}>
              {inv.status === "paid" ? t("pub.paid") : inv.status === "void" ? t("invState.void") : dueToday ? t("pub.dueToday") : overdue ? t("pub.wasDue", { date: date(inv.dueDate, tz) }) : t("pub.due", { date: date(inv.dueDate, tz) })}
            </small>
          </div>
          {inv.description && <p>{inv.description}</p>}

          {inv.status === "paid" && <p className="msg ok">{t("pub.paidMsg")}</p>}
          {inv.status === "void" && <p className="msg ok">{t("pub.voidMsg")}</p>}
          {inv.status === "payment_claimed" && <p className="msg ok">{t("pub.claimedMsg", { business: inv.business })}</p>}

          {inv.status === "open" && (
            <>
              {inv.payUrl && <a className="btn pay" href={inv.payUrl} target="_blank" rel="noreferrer noopener">{t("pub.payNow")}</a>}
              {inv.paymentInstructions && (
                <section>
                  <h2>{inv.payUrl ? t("pub.orTransfer") : t("pub.howToPay")}</h2>
                  <p className="instructions">{inv.paymentInstructions}</p>
                </section>
              )}
              {!inv.payUrl && !inv.paymentInstructions && <p className="mute">{inv.businessPhone ? t("pub.contactPhone", { business: inv.business, phone: inv.businessPhone }) : t("pub.contact", { business: inv.business })}</p>}
              <section className="claim">
                <h2>{t("pub.alreadyPaid")}</h2>
                <ActionForm action={publicClaimAction} submit={t("pub.iPaid")} pendingLabel={t("inbox.sending")}>
                  <input type="hidden" name="token" value={token} />
                  <label>{t("pub.noteLabel")}<span className="hint">{t("pub.noteHint")}</span><input id="claim-note" name="note" maxLength={300} /></label>
                </ActionForm>
              </section>
            </>
          )}
          {inv.businessPhone && <p className="small mute" style={{ marginBottom: 0 }}>{t("pub.questions")} <span dir="ltr">{inv.businessPhone}</span></p>}
        </article>
        <p className="small mute" style={{ textAlign: "center" }}>{t("pub.poweredBy")}</p>
        <LegalLinks t={t} lang={locale} target="_blank" />
      </main>
    </I18nProvider>
  );
}
