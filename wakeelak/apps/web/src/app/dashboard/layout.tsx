import type { Viewport } from "next";
import Link from "next/link";
import { unreadCount } from "@/lib/data/notifications";
import { logout } from "@/app/actions/auth";
import { NavLinks, type NavItem } from "@/components/NavLinks";
import { requireUser } from "@/lib/auth";
import { FeedbackButton } from "@/components/FeedbackButton";
import { Hologram } from "@/components/Hologram";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { billingOverview } from "@/lib/data/billing";
import { activeGrant } from "@/lib/data/support";
import { formatter } from "@/lib/format";
import { DEFAULT_ASSISTANT_NAME, holoTheme, PALETTE_SWATCH, paletteOf } from "@/lib/backdrop";
import { INSTALLABLE } from "@/lib/install";
import { getT } from "@/lib/i18n";
import { can, ROLE_KEYS } from "@/lib/permissions";

export const metadata = INSTALLABLE;
/** The phone's status bar takes the side bar's colour. */
export async function generateViewport(): Promise<Viewport> {
  const user = await requireUser();
  return { themeColor: PALETTE_SWATCH[paletteOf(user.business.palette)][0] };
}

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
  const { t, locale } = await getT();
  const { dateTime } = formatter(locale);
  const tz = user.business.timezone;
  // the owner and admins are told while support can look
  const grant = !user.support && can(user.role, "team:manage") ? await activeGrant(user.business.id) : null;
  // the platform team's workspace is not a shop: its members need only the platform and their account
  const internal = user.business.internal;
  const unread = internal || user.support ? 0 : await unreadCount(user.business.id, user.id);
  const items: NavItem[] = internal ? [{ href: "/admin", label: t("nav.admin") }, { href: "/dashboard/account", label: t("acct.nav") }] : [
    { href: "/dashboard", label: t("nav.home") },
    { href: "/dashboard/inbox", label: t("nav.inbox") },
    { href: "/dashboard/notifications", label: t("ntf.nav"), count: unread },
    ...(can(user.role, "email:manage") && !user.support ? [{ href: "/dashboard/email", label: t("eml.nav") }] : []),
    ...(can(user.role, "inbox:reply") && !user.support ? [{ href: "/dashboard/voice", label: t("vo.nav") }] : []),
    { href: "/dashboard/calendar", label: t("nav.calendar") },
    ...(can(user.role, "invoices:manage") ? [{ href: "/dashboard/invoices", label: t("nav.invoices") }] : []),
    { href: "/dashboard/knowledge", label: t("nav.knowledge") },
    { href: "/dashboard/services", label: t("nav.services") },
    { href: "/dashboard/team", label: t("nav.team") },
    ...(can(user.role, "analytics:view") ? [{ href: "/dashboard/analytics", label: t("nav.analytics") }] : []),
    ...(can(user.role, "settings:edit") ? [{ href: "/dashboard/settings", label: t("nav.settings") }] : []),
    ...(can(user.role, "billing:manage") ? [{ href: "/dashboard/billing", label: t("nav.billing") }] : []),
    { href: "/dashboard/support", label: t("sup.nav") },
    ...(!user.support ? [{ href: "/dashboard/account", label: t("acct.nav") }] : []),
    ...(user.platform ? [{ href: "/admin", label: t("nav.admin") }] : []),
  ];
  const theme = holoTheme(user.business.backdrop, user.business.palette);
  return (
    <div className={theme ? "shell holo-on" : "shell"} data-palette={paletteOf(user.business.palette)}>
      {theme && <Hologram theme={theme} name={user.business.assistantName ?? DEFAULT_ASSISTANT_NAME} className="holo-page" />}
      <nav className="nav" aria-label={t("nav.label")}>
        <Link href="/dashboard" className="logo">{t("app.name")}</Link>
        <NavLinks items={items} />
        <div className="who">
          {user.support ? (
            <>
              <div>{user.support.adminName}<small>{user.business.name}</small></div>
              <a href="/api/support/exit" className="exit">{t("sup.ro.exit")}</a>
            </>
          ) : (
            <>
              <LanguageSwitcher className="nav-lang" />
              <div>{user.name}<small>{t(ROLE_KEYS[user.role])} · {user.business.name}</small></div>
              <form action={logout}><button type="submit">{t("nav.logout")}</button></form>
            </>
          )}
        </div>
      </nav>
      <main className="main">
        {user.support ? (
          <>
            <div className="msg warn plan-banner" role="status">
              <span>{t("sup.ro.banner", { business: user.business.name, time: dateTime(user.support.until, tz) })}</span>
              <a href="/api/support/exit">{t("sup.ro.exit")}</a>
            </div>
            {/* every control is off: a support visit only looks */}
            <fieldset className="read-only" disabled>{children}</fieldset>
          </>
        ) : (
          <>
            {!internal && <PlanBanner businessId={user.business.id} canBill={can(user.role, "billing:manage")} />}
            {grant && (
              <div className="msg warn plan-banner" role="status">
                <span>{t("sup.banner", { time: dateTime(grant.expiresAt, tz) })}</span>
                <Link href="/dashboard/support#access">{t("sup.banner.manage")}</Link>
              </div>
            )}
            {children}
            <FeedbackButton />
          </>
        )}
      </main>
    </div>
  );
}
