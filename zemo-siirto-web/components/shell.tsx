import Image from "next/image";
import Link from "next/link";
import { PORTAL_LABEL, type Portal } from "@/lib/domain";
import { NavLinks } from "./client";
import { ThemeSwitch } from "./theme-switch";

export const Brand = ({ dark = false }: { dark?: boolean }) =>
  <Link href="/" className={`brand ${dark ? "brand-dark" : ""}`}>
    <Image src="/brand/zemo-mark.webp" alt="" width={143} height={96} className="brand-logo" />ZEMO
  </Link>;

/** Top bar + page navigation for a signed-in portal. */
export function PortalShell({ portal, name, children }: { portal: Portal; name: string; children: React.ReactNode }) {
  return <div className="pt">
    <header className="portal-top">
      <div className="shell portal-bar">
        <Brand /><span className="badge gold">{PORTAL_LABEL[portal]}</span>
        <span className="spacer" />
        <ThemeSwitch pageDefault="light" scale={0.38} />
        <span className="who">{name}</span>
        <form action="/auth/signout" method="post"><input type="hidden" name="portal" value={portal} />
          <button className="btn btn-outline btn-sm" id="signOut">Sign out</button></form>
      </div>
      <div className="shell"><NavLinks portal={portal} /></div>
    </header>
    <main className="shell portal-main">{children}</main>
  </div>;
}

/** Simple centred layout for login pages. */
export function AuthShell({ portal, children }: { portal: Portal; children: React.ReactNode }) {
  return <main className="shell auth-main pt">
    <div className="row auth-head"><Brand dark /><span className="badge gold">{PORTAL_LABEL[portal]}</span><ThemeSwitch pageDefault="light" scale={0.38} /></div>
    {children}
    <p className="muted center"><Link href="/">← Back to home</Link></p>
  </main>;
}
