import Link from "next/link";
import { redirect } from "next/navigation";
import { signup } from "@/app/actions/auth";
import { ActionForm } from "@/components/ActionForm";
import { AuthShell } from "@/components/AuthShell";
import { getCurrentUser } from "@/lib/auth";
import { TIMEZONES } from "@/lib/validation";

export const metadata = { title: "إنشاء حساب — وكيلك" };

export default async function SignupPage() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <AuthShell title="أنشئ حساب محلك">
      <ActionForm action={signup} submit="إنشاء الحساب" pendingLabel="جارٍ الإنشاء…">
        <div className="grid2">
          <label>اسم المحل<input id="businessName" name="businessName" required minLength={2} maxLength={80} autoComplete="organization" /></label>
          <label>نوع النشاط<input id="businessType" name="businessType" required minLength={2} maxLength={80} placeholder="صالون، عيادة، ورشة…" /></label>
        </div>
        <label>اسمك<input id="ownerName" name="ownerName" required minLength={2} maxLength={80} autoComplete="name" /></label>
        <label>البريد الإلكتروني<input id="email" name="email" type="email" required dir="ltr" autoComplete="email" /></label>
        <label>كلمة المرور<span className="hint">8 أحرف على الأقل</span><input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" dir="ltr" /></label>
        <label>المنطقة الزمنية للمحل
          <select id="timezone" name="timezone" defaultValue="Asia/Riyadh" dir="ltr">
            {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
          </select>
        </label>
      </ActionForm>
      <p className="small mute" style={{ marginTop: 16 }}>لديك حساب؟ <Link href="/login">سجّل الدخول</Link></p>
    </AuthShell>
  );
}
