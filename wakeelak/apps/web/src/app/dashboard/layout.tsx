import Link from "next/link";
import { logout } from "@/app/actions/auth";
import { NavLinks, type NavItem } from "@/components/NavLinks";
import { requireUser } from "@/lib/auth";
import { FeedbackButton } from "@/components/FeedbackButton";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { billingOverview } from "@/lib/data/billing";
import { getT } from "@/lib/i18n";
import { isPlatformAdmin } from "@/lib/platform";
import { can, ROLE_KEYS } from "@/lib/permissions";

async function PlanBanner({ businessId, canBill }: { businessId: string; canBill: boolean }) {
  const { t } = await getT();
  const { ent, usage } = await billingOverview(businessId);
  const near = usage.conversations >= ent.plan.conversations * 0.9;
  let text: string | null = null;
  let tone = "warn";
  if (ent.state === "trialing" && ent.trialDaysLeft !== null && ent.trialDaysLeft <= 3) text = t("banner.trialDays", { count: ent.trialDaysLeft });
  else if (ent.state === "trial_ended") { text = t("banner.trialEnded"); tone = "err"; }
  else if (ent.state === "past_due") text = t("banner.pastDue");
  else if (ent.state === "suspended" || ent.state === "canceled") { text = t("banner.stopped"); tone = "err"; }
  else if (usage.conversations >= ent.plan.conversations) { text = t("banner.exhausted"); tone = "err"; }
  else if (near) text = t("banner.near", { used: usage.conversations, max: ent.plan.conversations });
  if (!text) return null;
  return (
    <div className={`msg ${tone} plan-banner`} role="status">
      <span>{text}</span>
      {canBill ? <Link href="/dashboard/billing">{t("banner.choosePlan")}</Link> : <span>{t("banner.tellOwner")}</span>}
    </div>
  );
}

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const { t } = await getT();
  const items: NavItem[] = [
    { href: "/dashboard", label: t("nav.home") },
    { href: "/dashboard/inbox", label: t("nav.inbox") },
    { href: "/dashboard/calendar", label: t("nav.calendar") },
    ...(can(user.role, "invoices:manage") ? [{ href: "/dashboard/invoices", label: t("nav.invoices") }] : []),
    { href: "/dashboard/knowledge", label: t("nav.knowledge") },
    { href: "/dashboard/services", label: t("nav.services") },
    { href: "/dashboard/team", label: t("nav.team") },
    ...(can(user.role, "analytics:view") ? [{ href: "/dashboard/analytics", label: t("nav.analytics") }] : []),
    ...(can(user.role, "settings:edit") ? [{ href: "/dashboard/settings", label: t("nav.settings") }] : []),
    ...(can(user.role, "billing:manage") ? [{ href: "/dashboard/billing", label: t("nav.billing") }] : []),
    ...(isPlatformAdmin(user.email) ? [{ href: "/admin", label: t("nav.admin") }] : []),
  ];
  return (
    <div className="shell">
      <nav className="nav" aria-label={t("nav.label")}>
        <Link href="/dashboard" className="logo">{t("app.name")}</Link>
        <NavLinks items={items} />
        <div className="who">
          <LanguageSwitcher className="nav-lang" />
          <div>{user.name}<small>{t(ROLE_KEYS[user.role])} · {user.business.name}</small></div>
          <form action={logout}><button type="submit">{t("nav.logout")}</button></form>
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
