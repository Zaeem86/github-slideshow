import Link from "next/link";
import type { MessageKey } from "@wakeelak/i18n";
import { AutoRefresh } from "@/components/AutoRefresh";
import { requireUser } from "@/lib/auth";
import { inboxCounts, listConversations, type InboxFilter } from "@/lib/data/inbox";
import { formatter } from "@/lib/format";
import { getT, pageTitle } from "@/lib/i18n";
import { CHANNEL, CONV_STATUS } from "@/lib/labels";

export const generateMetadata = pageTitle("nav.inbox");

const TABS: { key: InboxFilter; label: MessageKey; status?: string }[] = [
  { key: "attention", label: "conv.needsHuman", status: "attention" },
  { key: "all", label: "inbox.allOpen" },
  { key: "bot", label: "conv.bot", status: "bot" },
  { key: "human", label: "conv.human", status: "human" },
  { key: "closed", label: "conv.closed", status: "closed" },
];

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const user = await requireUser();
  const { t, locale } = await getT();
  const fmt = formatter(locale);
  const f = (await searchParams).f;
  const filter: InboxFilter = TABS.some((tab) => tab.key === f) ? (f as InboxFilter) : "attention";
  const [list, counts] = await Promise.all([listConversations(user.business.id, filter), inboxCounts(user.business.id)]);
  const tz = user.business.timezone;
  const today = fmt.date(new Date(), tz);
  return (
    <>
      <AutoRefresh />
      <h1>{t("nav.inbox")}</h1>
      <nav className="tabs" aria-label={t("inbox.filter")}>
        {TABS.map((tab) => (
          <Link key={tab.key} href={`/dashboard/inbox?f=${tab.key}`} aria-current={filter === tab.key ? "page" : undefined}>
            {t(tab.label)}{tab.status && counts[tab.status] ? <span className="count">{counts[tab.status]}</span> : null}
          </Link>
        ))}
      </nav>
      <section className="card" style={{ padding: 0 }}>
        {list.length === 0 && (
          <p className="empty" style={{ padding: 20 }}>
            {filter === "attention" ? t("inbox.emptyAttention") : t("inbox.empty")}
          </p>
        )}
        {list.map((c) => {
          const at = new Date(c.lastMessageAt);
          const [label, cls] = CONV_STATUS[c.status];
          return (
            <Link key={c.id} href={`/dashboard/inbox/${c.id}`} className="conv">
              <div>
                <b>{c.customer ?? c.phone ?? t("home.customer")}</b>{c.channel && <span className="tag">{CHANNEL[c.channel] ? t(CHANNEL[c.channel]) : c.channel}</span>}
                <small>{c.lastRole === "customer" ? "" : c.lastRole === "staff" ? t("inbox.you") : t("inbox.agentPrefix")}{(c.last ?? "").slice(0, 90)}</small>
              </div>
              <div className="meta">
                {c.draft && <span className="st warn">{t("appr.waiting")}</span>}
                <span className={`st ${cls}`}>{t(label)}</span>
                <small>{fmt.date(at, tz) === today ? fmt.time(at, tz) : fmt.date(at, tz)}</small>
              </div>
            </Link>
          );
        })}
      </section>
    </>
  );
}
