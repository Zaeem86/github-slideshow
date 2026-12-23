import Link from "next/link";
import { logout } from "@/app/actions/auth";
import { NavLinks, type NavItem } from "@/components/NavLinks";
import { requireUser } from "@/lib/auth";
import { FeedbackButton } from "@/components/FeedbackButton";
import { billingOverview } from "@/lib/data/billing";
import { isPlatformAdmin } from "@/lib/platform";
import { can, ROLE_LABELS } from "@/lib/permissions";

async function PlanBanner({ businessId, canBill }: { businessId: string; canBill: boolean }) {
  const { ent, usage } = await billingOverview(businessId);
  const near = usage.conversations >= ent.plan.conversations * 0.9;
  let text: string | null = null;
  let tone = "warn";
  if (ent.state === "trialing" && ent.trialDaysLeft !== null && ent.trialDaysLeft <= 3) text = `تبقّى ${ent.trialDaysLeft} يوم على نهاية التجربة المجانية.`;
  else if (ent.state === "trial_ended") { text = "انتهت التجربة المجانية: الوكيل لا يرد على العملاء الآن."; tone = "err"; }
  else if (ent.state === "past_due") text = "تعذّر تجديد الاشتراك. حدّث طريقة الدفع حتى لا يتوقف الوكيل.";
  else if (ent.state === "suspended" || ent.state === "canceled") { text = "الاشتراك متوقف: الوكيل لا يرد على العملاء الآن."; tone = "err"; }
  else if (usage.conversations >= ent.plan.conversations) { text = "استُنفدت محادثات هذا الشهر: المحادثات الجديدة تُحوَّل للفريق."; tone = "err"; }
  else if (near) text = `استُخدم ${usage.conversations} من ${ent.plan.conversations} محادثة هذا الشهر.`;
  if (!text) return null;
  return (
    <div className={`msg ${tone} plan-banner`} role="status">
      <span>{text}</span>
      {canBill ? <Link href="/dashboard/billing">اختر باقة ←</Link> : <span>أخبر مالك المحل.</span>}
    </div>
  );
}

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const items: NavItem[] = [
    { href: "/dashboard", label: "الرئيسية" },
    { href: "/dashboard/inbox", label: "المحادثات" },
    { href: "/dashboard/calendar", label: "المواعيد" },
    ...(can(user.role, "invoices:manage") ? [{ href: "/dashboard/invoices", label: "الفواتير" }] : []),
    { href: "/dashboard/knowledge", label: "قاعدة المعرفة" },
    { href: "/dashboard/services", label: "الخدمات" },
    { href: "/dashboard/team", label: "الفريق" },
    ...(can(user.role, "analytics:view") ? [{ href: "/dashboard/analytics", label: "التقارير" }] : []),
    ...(can(user.role, "settings:edit") ? [{ href: "/dashboard/settings", label: "الإعدادات" }] : []),
    ...(can(user.role, "billing:manage") ? [{ href: "/dashboard/billing", label: "الاشتراك" }] : []),
    ...(isPlatformAdmin(user.email) ? [{ href: "/admin", label: "إدارة المنصة" }] : []),
  ];
  return (
    <div className="shell">
      <nav className="nav" aria-label="أقسام اللوحة">
        <Link href="/dashboard" className="logo">وكيلك</Link>
        <NavLinks items={items} />
        <div className="who">
          <div>{user.name}<small>{ROLE_LABELS[user.role]} · {user.business.name}</small></div>
          <form action={logout}><button type="submit">خروج</button></form>
        </div>
      </nav>
      <main className="main">
        <PlanBanner businessId={user.business.id} canBill={can(user.role, "billing:manage")} />
        {children}
        <FeedbackButton />
      </main>
    </div>
  );
}
