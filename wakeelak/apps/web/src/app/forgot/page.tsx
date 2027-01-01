import Link from "next/link";
import { redirect } from "next/navigation";
import { forgotPasswordAction } from "@/app/actions/auth";
import { ActionForm } from "@/components/ActionForm";
import { AuthShell } from "@/components/AuthShell";
import { SupportContact } from "@/components/SupportContact";
import { getCurrentUser } from "@/lib/auth";
import { getT } from "@/lib/i18n";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("pw.forgotMeta") };
}

export default async function ForgotPage() {
  if (await getCurrentUser()) redirect("/dashboard");
  const { t } = await getT();
  return (
    <AuthShell title={t("pw.forgotTitle")}>
      <p className="mute">{t("pw.forgotBody")}</p>
      <ActionForm action={forgotPasswordAction} submit={t("pw.send")} pendingLabel={t("pw.sending")}>
        <label>{t("auth.email")}<input id="email" name="email" type="email" required dir="ltr" autoComplete="email" /></label>
      </ActionForm>
      <p className="small mute" style={{ marginTop: 16 }}><Link href="/login">{t("pw.backToLogin")}</Link></p>
      <SupportContact t={t} className="small mute" />
    </AuthShell>
  );
}
