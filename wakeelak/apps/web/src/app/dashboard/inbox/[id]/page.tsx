import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { approveDraftAction, closeAction, discardDraftAction, rateReplyAction, replyAction, returnToBotAction, takeOverAction } from "@/app/actions/inbox";
import { ActionForm } from "@/components/ActionForm";
import { AutoRefresh } from "@/components/AutoRefresh";
import { VoiceInput } from "@/components/VoiceInput";
import { speechConfigured } from "@wakeelak/channels";
import { requireUser } from "@/lib/auth";
import { getConversation } from "@/lib/data/inbox";
import { fmtWeekday, translateMsg, type MessageKey } from "@wakeelak/i18n";
import type { DraftAction } from "@wakeelak/db";
import { formatter } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { CHANNEL, CONV_STATUS, DELIVERY, HANDOFF_REASON } from "@/lib/labels";
import { can } from "@/lib/permissions";

type ToolCall = { name: string; input: unknown; output: string; isError?: boolean };
const TOOL_LABEL: Record<string, MessageKey> = {
  search_knowledge: "tool.search_knowledge", handoff_to_human: "tool.handoff_to_human", check_availability: "tool.check_availability",
  book_appointment: "tool.book_appointment", list_my_appointments: "tool.list_my_appointments", cancel_appointment: "tool.cancel_appointment",
  reschedule_appointment: "tool.reschedule_appointment", list_my_invoices: "tool.list_my_invoices", report_payment: "tool.report_payment",
};

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const c = await getConversation(user.business.id, id);
  if (!c) notFound();
  const { t, locale } = await getT();
  const { date, time } = formatter(locale);
  const tz = user.business.timezone;
  const canRate = can(user.role, "analytics:view");
  const [label, cls] = CONV_STATUS[c.status];
  const Btn = ({ action, children, ghost }: { action: (f: FormData) => Promise<void>; children: React.ReactNode; ghost?: boolean }) => (
    <form action={action}><input type="hidden" name="id" value={c.id} /><button className={`btn sm${ghost ? " ghost" : ""}`}>{children}</button></form>
  );

  const when = (d?: string, hm?: string) => (d ? `${fmtWeekday(locale, d)} ${hm ?? ""}`.trim() : "");
  const describe = (a: DraftAction) => {
    const vars = { service: a.info.service ?? t("cal.deletedService"), when: when(a.info.date, a.info.time), from: when(a.info.fromDate, a.info.fromTime) };
    return t(a.name === "book_appointment" ? "appr.book" : a.name === "cancel_appointment" ? "appr.cancel" : "appr.move", vars);
  };

  return (
    <>
      <AutoRefresh ms={4000} />
      <div className="inline" style={{ justifyContent: "space-between" }}>
        <div>
          <Link href="/dashboard/inbox" className="small">{t("inbox.back")}</Link>
          <h1 style={{ margin: "4px 0 0" }}>{c.customer ?? c.phone ?? t("home.customer")}</h1>
          <span className={`st ${cls}`}>{t(label)}</span>
          {c.channel && <span className="tag">{CHANNEL[c.channel] ? t(CHANNEL[c.channel]) : c.channel}</span>}
          {c.phone && <span className="small mute" dir="ltr"> {c.phone}</span>}
          {c.channel === "email" && c.email && <span className="small mute" dir="ltr"> {c.email}</span>}
          {c.assignedName && <span className="small mute"> · {t("inbox.with", { name: c.assignedName })}</span>}
        </div>
        <div className="inline">
          {(c.status === "bot" || c.status === "needs_human") && <Btn action={takeOverAction}>{t("inbox.takeOver")}</Btn>}
          {c.status !== "bot" && <Btn action={returnToBotAction} ghost>{t("inbox.returnToBot")}</Btn>}
          {c.status !== "closed" && <Btn action={closeAction} ghost>{t("common.close")}</Btn>}
        </div>
      </div>

      {c.openHandoffs.map((h) => (
        <p key={h.id} className="msg err" style={{ margin: 0 }}>
          <b>{HANDOFF_REASON[h.reason] ? t(HANDOFF_REASON[h.reason]) : h.reason}:</b> {translateMsg(t, h.summary)}
        </p>
      ))}

      <section className="card thread">
        {c.messages.map((m) => {
          const at = new Date(m.createdAt);
          const tools = (m.toolCalls as ToolCall[] | null) ?? [];
          return (
            <div key={m.id} className={`tm ${m.role}`}>
              <small>{t(m.role === "customer" ? "inbox.roleCustomer" : m.role === "agent" ? "inbox.roleAgent" : m.role === "staff" ? "inbox.roleStaff" : "inbox.roleSystem")} · {date(at, tz)} {time(at, tz)}</small>
              <div className="bubble">{m.body}</div>
              {m.deliveryStatus && (
                <small className={m.deliveryStatus === "failed" ? "dlv-failed" : undefined}>
                  {DELIVERY[m.deliveryStatus] ? t(DELIVERY[m.deliveryStatus]) : m.deliveryStatus}{m.deliveryError ? `: ${translateMsg(t, m.deliveryError)}` : ""}
                </small>
              )}
              {canRate && m.role === "agent" && (
                <form action={rateReplyAction} className="rate" aria-label={t("inbox.rate")}>
                  <input type="hidden" name="messageId" value={m.id} />
                  <button name="rating" value="1" aria-pressed={c.ratings.get(m.id) === 1} title={t("inbox.rateGood")}>👍</button>
                  <button name="rating" value="-1" aria-pressed={c.ratings.get(m.id) === -1} title={t("inbox.rateBad")}>👎</button>
                </form>
              )}
              {tools.length > 0 && (
                <details className="tools">
                  <summary>{t("inbox.usedTools", { count: tools.length })}</summary>
                  {tools.map((tc, i) => (
                    <div key={i} className="tool">
                      <b>{TOOL_LABEL[tc.name] ? t(TOOL_LABEL[tc.name]) : tc.name}</b> <code dir="ltr">{JSON.stringify(tc.input)}</code>
                      <pre>{tc.output}</pre>
                    </div>
                  ))}
                </details>
              )}
            </div>
          );
        })}
      </section>

      {c.draft && c.status !== "closed" && (
        <section className="card draft" id="draft">
          <h2>{t("appr.title")}</h2>
          <p className="mute" style={{ marginTop: 0 }}>{t("appr.hint")}</p>
          {c.messages.some((m) => m.role === "customer" && m.createdAt > c.draft!.createdAt) && <p className="msg err">{t("appr.stale")}</p>}
          {c.draft.actions.length > 0 && (
            <>
              <p className="small" style={{ marginBottom: 4 }}><b>{t("appr.actions")}</b></p>
              <ul className="small" style={{ marginTop: 0 }}>
                {c.draft.actions.map((a, i) => <li key={i}>{describe(a)}</li>)}
              </ul>
            </>
          )}
          <ActionForm key={c.draft.id} action={approveDraftAction} submit={c.draft.actions.length ? t("appr.approveDo") : t("appr.approve")} pendingLabel={t("inbox.sending")} keepOnSuccess>
            <input type="hidden" name="id" value={c.id} />
            <input type="hidden" name="draftId" value={c.draft.id} />
            <label>{t("appr.reply")}
              <textarea id="draft-body" name="body" required maxLength={2000} style={{ minHeight: 110 }} defaultValue={c.draft.body} dir="auto" />
            </label>
            <VoiceInput target="draft-body" server={speechConfigured()} />
          </ActionForm>
          <form action={discardDraftAction}>
            <input type="hidden" name="id" value={c.id} />
            <input type="hidden" name="draftId" value={c.draft.id} />
            <button className="btn danger sm">{t("appr.discard")}</button>
          </form>
        </section>
      )}

      {c.status !== "closed" ? (
        <section className="card">
          <ActionForm action={replyAction} submit={t("inbox.send")} pendingLabel={t("inbox.sending")}>
            <input type="hidden" name="id" value={c.id} />
            <label>{t("inbox.replyLabel")}<span className="hint">{t("inbox.replyHint")}{c.channel === "whatsapp" ? ` ${t("inbox.replyWhatsapp")}` : c.channel === "email" ? ` ${t("eml.replyHint")}` : ""}</span>
              <textarea id="reply-body" name="body" required maxLength={2000} style={{ minHeight: 80 }} dir="auto" />
            </label>
            <VoiceInput target="reply-body" server={speechConfigured()} />
          </ActionForm>
        </section>
      ) : <p className="mute">{t("inbox.closedNote")}</p>}
    </>
  );
}
