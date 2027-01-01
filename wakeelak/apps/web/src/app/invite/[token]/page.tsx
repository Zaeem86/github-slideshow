import type { Metadata } from "next";
import Link from "next/link";
import { toLocale, translator } from "@wakeelak/i18n";
import { acceptInviteAction } from "@/app/actions/auth";
import { ActionForm } from "@/components/ActionForm";
import { AuthShell } from "@/components/AuthShell";
import { invitationByToken } from "@/lib/data/invites";
import { isTokenShape } from "@/lib/data/tokens";
import { getLocale } from "@/lib/i18n";
import { ROLE_KEYS } from "@/lib/permissions";

type Props = { params: Promise<{ token: string }> };

const load = async (token: string) => (isTokenShape(token) ? invitationByToken(token) : null);

// The link is secret: not indexed, and not sent on as a Referer
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const inv = await load((await params).token);
  const t = translator(inv ? toLocale(inv.locale) : await getLocale());
  return { title: `${t("join.meta")} — ${t("app.name")}`, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function InvitePage({ params }: Props) {
  const { token } = await params;
  const inv = await load(token);
  if (!inv) {
    const locale = await getLocale();
    const t = translator(locale);
    return (
      <AuthShell title={t("join.invalidTitle")} locale={locale}>
        <p>{t("join.invalidBody")}</p>
        <p><Link href="/login">{t("pw.backToLogin")}</Link></p>
      </AuthShell>
    );
  }
  const locale = toLocale(inv.locale);
  const t = translator(locale);
  return (
    <AuthShell title={t("join.title", { business: inv.business })} locale={locale}>
      <p className="mute">{t("join.body", { name: inv.name, business: inv.business, role: t(ROLE_KEYS[inv.role]) })}</p>
      <ActionForm action={acceptInviteAction} submit={t("join.submit")} pendingLabel={t("join.creating")}>
        <input type="hidden" name="token" value={token} />
        <label>{t("auth.email")}<input id="email" name="email" type="email" value={inv.email} readOnly dir="ltr" autoComplete="username" /></label>
        <label>{t("join.password")}<span className="hint">{t("auth.passwordHint")}</span>
          <input id="password" name="password" type="password" required minLength={8} dir="ltr" autoComplete="new-password" />
        </label>
      </ActionForm>
    </AuthShell>
  );
}
