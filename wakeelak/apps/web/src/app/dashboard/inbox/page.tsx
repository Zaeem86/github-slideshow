import Link from "next/link";
import { AutoRefresh } from "@/components/AutoRefresh";
import { requireUser } from "@/lib/auth";
import { inboxCounts, listConversations, type InboxFilter } from "@/lib/data/inbox";
import { date, time } from "@/lib/format";
import { CHANNEL, CONV_STATUS } from "@/lib/labels";

export const metadata = { title: "المحادثات — وكيلك" };

const TABS: { key: InboxFilter; label: string; status?: string }[] = [
  { key: "attention", label: "تحتاج تدخلك", status: "needs_human" },
  { key: "all", label: "كل المفتوحة" },
  { key: "bot", label: "مع الوكيل", status: "bot" },
  { key: "human", label: "مع موظف", status: "human" },
  { key: "closed", label: "مغلقة", status: "closed" },
];

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const user = await requireUser();
  const f = (await searchParams).f;
  const filter: InboxFilter = TABS.some((t) => t.key === f) ? (f as InboxFilter) : "attention";
  const [list, counts] = await Promise.all([listConversations(user.business.id, filter), inboxCounts(user.business.id)]);
  const tz = user.business.timezone;
  const today = date(new Date(), tz);
  return (
    <>
      <AutoRefresh />
      <h1>المحادثات</h1>
      <nav className="tabs" aria-label="تصفية المحادثات">
        {TABS.map((t) => (
          <Link key={t.key} href={`/dashboard/inbox?f=${t.key}`} aria-current={filter === t.key ? "page" : undefined}>
            {t.label}{t.status && counts[t.status] ? <span className="count">{counts[t.status]}</span> : null}
          </Link>
        ))}
      </nav>
      <section className="card" style={{ padding: 0 }}>
        {list.length === 0 && (
          <p className="empty" style={{ padding: 20 }}>
            {filter === "attention" ? "لا محادثات تنتظرك. الوكيل يتولى الأمر." : "لا محادثات هنا بعد. ركّب ودجت الموقع من الإعدادات لتبدأ المحادثات."}
          </p>
        )}
        {list.map((c) => {
          const at = new Date(c.lastMessageAt);
          const [label, cls] = CONV_STATUS[c.status];
          return (
            <Link key={c.id} href={`/dashboard/inbox/${c.id}`} className="conv">
              <div>
                <b>{c.customer ?? c.phone ?? "عميل"}</b>{c.channel && <span className="tag">{CHANNEL[c.channel] ?? c.channel}</span>}
                <small>{c.lastRole === "customer" ? "" : c.lastRole === "staff" ? "أنت: " : "الوكيل: "}{(c.last ?? "").slice(0, 90)}</small>
              </div>
              <div className="meta">
                <span className={`st ${cls}`}>{label}</span>
                <small>{date(at, tz) === today ? time(at, tz) : date(at, tz)}</small>
              </div>
            </Link>
          );
        })}
      </section>
    </>
  );
}
