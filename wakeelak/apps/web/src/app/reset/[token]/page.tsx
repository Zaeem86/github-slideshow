import type { Metadata } from "next";
import Link from "next/link";
import { resetPasswordAction } from "@/app/actions/auth";
import { ActionForm } from "@/components/ActionForm";
import { AuthShell } from "@/components/AuthShell";
import { passwordResetIsValid } from "@/lib/data/password-resets";
import { isTokenShape } from "@/lib/data/tokens";
import { getT } from "@/lib/i18n";

type Props = { params: Promise<{ token: string }> };

// The link is secret: not indexed, and not sent on as a Referer
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("pw.forgotMeta"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function ResetPage({ params }: Props) {
  const { token } = await params;
  const { t } = await getT();
  const valid = isTokenShape(token) && (await passwordResetIsValid(token));
  if (!valid) {
    return (
      <AuthShell title={t("pw.invalidTitle")}>
        <p>{t("pw.invalidBody")}</p>
        <p><Link href="/forgot" className="btn">{t("pw.requestNew")}</Link></p>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={t("pw.resetTitle")}>
      <ActionForm action={resetPasswordAction} submit={t("pw.save")}>
        <input type="hidden" name="token" value={token} />
        <label>{t("pw.newPassword")}<span className="hint">{t("auth.passwordHint")}</span>
          <input id="password" name="password" type="password" required minLength={8} dir="ltr" autoComplete="new-password" />
        </label>
      </ActionForm>
    </AuthShell>
  );
}
