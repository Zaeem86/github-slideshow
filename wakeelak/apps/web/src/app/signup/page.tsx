import Link from "next/link";
import { redirect } from "next/navigation";
import { LOCALES, LOCALE_NAMES } from "@wakeelak/i18n";
import { signup } from "@/app/actions/auth";
import { ActionForm } from "@/components/ActionForm";
import { AuthShell } from "@/components/AuthShell";
import { getCurrentUser } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { DEFAULT_TIMEZONE, TIMEZONES } from "@/lib/validation";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("auth.signupMeta") };
}

/** "I accept the {terms} and have read the {privacy}." → text and the two placeholders, to put links in their place. */
const acceptParts = (s: string) => s.split(/(\{terms\}|\{privacy\})/).filter(Boolean);

export default async function SignupPage() {
  if (await getCurrentUser()) redirect("/dashboard");
  const { t, locale } = await getT();
  return (
    <AuthShell title={t("auth.signupTitle")}>
      <ActionForm action={signup} submit={t("auth.signup")} pendingLabel={t("auth.signingUp")}>
        <div className="grid2">
          <label>{t("auth.businessName")}<input id="businessName" name="businessName" required minLength={2} maxLength={80} autoComplete="organization" /></label>
          <label>{t("auth.businessType")}<input id="businessType" name="businessType" required minLength={2} maxLength={80} placeholder={t("auth.businessTypePh")} /></label>
        </div>
        <label>{t("auth.ownerName")}<input id="ownerName" name="ownerName" required minLength={2} maxLength={80} autoComplete="name" /></label>
        <label>{t("auth.email")}<input id="email" name="email" type="email" required dir="ltr" autoComplete="email" /></label>
        <label>{t("auth.password")}<span className="hint">{t("auth.passwordHint")}</span><input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" dir="ltr" /></label>
        <div className="grid2">
          <label>{t("auth.timezone")}
            <select id="timezone" name="timezone" defaultValue={DEFAULT_TIMEZONE} dir="ltr">
              {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
            </select>
          </label>
          <label>{t("auth.customerLanguage")}
            <select id="locale" name="locale" defaultValue={locale}>
              {LOCALES.map((l) => <option key={l} value={l}>{LOCALE_NAMES[l]}</option>)}
            </select>
          </label>
        </div>
        <p className="small mute" style={{ marginTop: -8 }}>{t("auth.customerLanguageHint")}</p>
        <label className="agree">
          <input id="acceptTerms" name="acceptTerms" type="checkbox" value="yes" required />
          <span>{acceptParts(t("legal.accept")).map((part, i) =>
            part === "{terms}" ? <Link key={i} href="/terms" target="_blank">{t("legal.acceptTerms")}</Link>
            : part === "{privacy}" ? <Link key={i} href="/privacy" target="_blank">{t("legal.acceptPrivacy")}</Link>
            : part)}</span>
        </label>
      </ActionForm>
      <p className="small mute" style={{ marginTop: 16 }}>{t("auth.haveAccount")} <Link href="/login">{t("auth.goLogin")}</Link></p>
    </AuthShell>
  );
}
