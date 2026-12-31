"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavItem = { href: string; label: string; soon?: string; count?: number };

export function NavLinks({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <>
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={path === i.href ? "page" : undefined}>
          <span>{i.label}</span>
          {i.soon && <span className="soon">{i.soon}</span>}
          {!!i.count && <span className="count">{i.count > 99 ? "99+" : i.count}</span>}
        </Link>
      ))}
    </>
  );
}
