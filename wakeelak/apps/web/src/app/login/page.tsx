import Link from "next/link";
import { redirect } from "next/navigation";
import { login } from "@/app/actions/auth";
import { ActionForm } from "@/components/ActionForm";
import { AuthShell } from "@/components/AuthShell";
import { getCurrentUser } from "@/lib/auth";

export const metadata = { title: "تسجيل الدخول — وكيلك" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  if (await getCurrentUser()) redirect("/dashboard");
  const { deleted } = await searchParams;
  return (
    <AuthShell title="تسجيل الدخول">
      {deleted && <p className="msg ok" role="status">حُذف المحل وكل بياناته.</p>}
      <ActionForm action={login} submit="دخول" pendingLabel="جارٍ الدخول…">
        <label>البريد الإلكتروني<input id="email" name="email" type="email" required dir="ltr" autoComplete="email" /></label>
        <label>كلمة المرور<input id="password" name="password" type="password" required dir="ltr" autoComplete="current-password" /></label>
      </ActionForm>
      <p className="small mute" style={{ marginTop: 16 }}>محل جديد؟ <Link href="/signup">أنشئ حساباً</Link></p>
    </AuthShell>
  );
}
