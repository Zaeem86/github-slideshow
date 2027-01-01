import type { Metadata } from "next";
import Link from "next/link";
import { toLocale, translator } from "@wakeelak/i18n";
import { confirmEmailAction } from "@/app/actions/profile";
import { ActionForm } from "@/components/ActionForm";
import { AuthShell } from "@/components/AuthShell";
import { emailChangeByToken } from "@/lib/data/profile";
import { isTokenShape } from "@/lib/data/tokens";
import { getLocale } from "@/lib/i18n";

type Props = { params: Promise<{ token: string }> };

/** The link opens in its owner's language, signed in or not. */
async function load(token: string) {
  const change = isTokenShape(token) ? await emailChangeByToken(token) : null;
  const locale = change ? toLocale(change.locale ?? change.businessLocale) : await getLocale();
  return { change, locale, t: translator(locale) };
}

// The link is secret: not indexed, and not sent on as a Referer
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { t } = await load((await params).token);
  return { title: `${t("acct.confirmTitle")} — ${t("app.name")}`, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

/** Opening the link changes nothing (mail scanners open links too): the button does. */
export default async function ConfirmEmailPage({ params }: Props) {
  const { token } = await params;
  const { change, locale, t } = await load(token);
  if (!change) {
    return (
      <AuthShell title={t("acct.linkInvalidTitle")} locale={locale}>
        <p>{t("acct.linkInvalid")}</p>
        <p><Link href="/dashboard/account" className="btn">{t("acct.title")}</Link></p>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={t("acct.confirmTitle")} locale={locale}>
      <p>{t("acct.confirmBody")} <b dir="ltr">{change.email}</b></p>
      <ActionForm action={confirmEmailAction} submit={t("acct.confirm")}>
        <input type="hidden" name="token" value={token} />
        <label>{t("acct.current")}<input id="current" name="current" type="password" required dir="ltr" autoComplete="current-password" /></label>
      </ActionForm>
    </AuthShell>
  );
}
