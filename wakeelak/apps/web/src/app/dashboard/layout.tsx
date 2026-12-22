import Link from "next/link";
import { logout } from "@/app/actions/auth";
import { NavLinks, type NavItem } from "@/components/NavLinks";
import { requireUser } from "@/lib/auth";
import { can, ROLE_LABELS } from "@/lib/permissions";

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
    ...(can(user.role, "settings:edit") ? [{ href: "/dashboard/settings", label: "الإعدادات" }] : []),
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
      <main className="main">{children}</main>
    </div>
  );
}
