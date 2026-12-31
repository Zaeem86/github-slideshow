import type { Metadata } from "next";
import Link from "next/link";
import { toLocale, translator } from "@wakeelak/i18n";
import { acceptPlatformInviteAction } from "@/app/actions/platform-team";
import { ActionForm } from "@/components/ActionForm";
import { AuthShell } from "@/components/AuthShell";
import { platformInviteByToken } from "@/lib/data/platform-team";
import { isTokenShape } from "@/lib/data/tokens";
import { getLocale } from "@/lib/i18n";

type Props = { params: Promise<{ token: string }> };

async function load(token: string) {
  const invite = isTokenShape(token) ? await platformInviteByToken(token) : null;
  const locale = invite ? toLocale(invite.locale) : await getLocale();
  return { invite, locale, t: translator(locale) };
}

// The link is secret: not indexed, and not sent on as a Referer
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { t } = await load((await params).token);
  return { title: `${t("pt.join")} — ${t("app.name")}`, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function JoinPlatformTeamPage({ params }: Props) {
  const { token } = await params;
  const { invite, locale, t } = await load(token);
  if (!invite) {
    return (
      <AuthShell title={t("join.invalidTitle")} locale={locale}>
        <p>{t("join.invalidBody")}</p>
        <p><Link href="/login">{t("pw.backToLogin")}</Link></p>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={t("pt.join")} locale={locale}>
      <p className="mute">{t("pt.joinBody", { name: invite.name })}</p>
      <ActionForm action={acceptPlatformInviteAction} submit={t("join.submit")} pendingLabel={t("join.creating")}>
        <input type="hidden" name="token" value={token} />
        <label>{t("auth.email")}<input id="email" name="email" type="email" value={invite.email} readOnly dir="ltr" autoComplete="username" /></label>
        <label>{t("join.password")}<span className="hint">{t("auth.passwordHint")}</span>
          <input id="password" name="password" type="password" required minLength={8} dir="ltr" autoComplete="new-password" />
        </label>
      </ActionForm>
    </AuthShell>
  );
}
