import Link from "next/link";
import { redirect } from "next/navigation";
import { login } from "@/app/actions/auth";
import { ActionForm } from "@/components/ActionForm";
import { AuthShell } from "@/components/AuthShell";
import { SupportContact } from "@/components/SupportContact";
import { getCurrentUser } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { INSTALL_VIEWPORT, INSTALLABLE } from "@/lib/install";

export async function generateMetadata() {
  const { t } = await getT();
  return { ...INSTALLABLE, title: t("auth.loginMeta") };
}
export const viewport = INSTALL_VIEWPORT;

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  if (await getCurrentUser()) redirect("/dashboard");
  const { deleted } = await searchParams;
  const { t } = await getT();
  return (
    <AuthShell title={t("auth.loginTitle")}>
      {deleted && <p className="msg ok" role="status">{t("auth.deleted")}</p>}
      <ActionForm action={login} submit={t("auth.login")} pendingLabel={t("auth.loggingIn")}>
        <label>{t("auth.email")}<input id="email" name="email" type="email" required dir="ltr" autoComplete="email" /></label>
        <label>{t("auth.password")}<input id="password" name="password" type="password" required dir="ltr" autoComplete="current-password" /></label>
        <p className="small" style={{ marginTop: -4 }}><Link href="/forgot">{t("pw.forgotLink")}</Link></p>
      </ActionForm>
      <p className="small mute" style={{ marginTop: 16 }}>{t("auth.newBusiness")} <Link href="/signup">{t("auth.createAccount")}</Link></p>
      <SupportContact t={t} className="small mute" />
    </AuthShell>
  );
}
