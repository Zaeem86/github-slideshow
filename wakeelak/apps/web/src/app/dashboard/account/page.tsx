import { cancelEmailChangeAction, changeEmailAction, changePasswordAction, saveNameAction } from "@/app/actions/profile";
import { ActionForm } from "@/components/ActionForm";
import { Denied } from "@/components/Denied";
import { requireUser } from "@/lib/auth";
import { pendingEmail } from "@/lib/data/profile";
import { getT, pageTitle } from "@/lib/i18n";

export const generateMetadata = pageTitle("acct.title");

export default async function AccountPage() {
  const user = await requireUser();
  if (user.support) return <Denied />;
  const { t } = await getT();
  const pending = await pendingEmail(user.id);
  return (
    <>
      <h1>{t("acct.title")}</h1>
      <section className="card" style={{ maxWidth: 560 }} id="name">
        <h2>{t("f.name")}</h2>
        <ActionForm action={saveNameAction} submit={t("common.save")} keepOnSuccess>
          <label>{t("f.name")}<input id="acct-name" name="name" required minLength={2} maxLength={80} defaultValue={user.name} autoComplete="name" /></label>
        </ActionForm>
      </section>

      <section className="card" style={{ maxWidth: 560 }} id="email">
        <h2>{t("acct.email")}</h2>
        <p className="mute" style={{ marginTop: 0 }}>{t("acct.emailNow")} <b dir="ltr">{user.email}</b></p>
        {pending && (
          <div className="msg warn">
            {t("acct.pending")} <b dir="ltr">{pending}</b>
            <form action={cancelEmailChangeAction}><button className="btn ghost sm">{t("common.cancel")}</button></form>
          </div>
        )}
        <ActionForm action={changeEmailAction} submit={t("acct.changeEmail")}>
          <label>{t("acct.newEmail")}<span className="hint">{t("acct.emailHint")}</span>
            <input id="acct-email" name="email" type="email" required dir="ltr" autoComplete="email" />
          </label>
          <label>{t("acct.current")}<input id="acct-email-current" name="current" type="password" required dir="ltr" autoComplete="current-password" /></label>
        </ActionForm>
      </section>

      <section className="card" style={{ maxWidth: 560 }} id="password">
        <h2>{t("acct.password")}</h2>
        <ActionForm action={changePasswordAction} submit={t("acct.changePassword")}>
          <label>{t("acct.current")}<input id="acct-current" name="current" type="password" required dir="ltr" autoComplete="current-password" /></label>
          <label>{t("acct.newPassword")}<span className="hint">{t("acct.passwordHint")}</span>
            <input id="acct-new" name="password" type="password" required minLength={8} maxLength={200} dir="ltr" autoComplete="new-password" />
          </label>
        </ActionForm>
      </section>
    </>
  );
}
