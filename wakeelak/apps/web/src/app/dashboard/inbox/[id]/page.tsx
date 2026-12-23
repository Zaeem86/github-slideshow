import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { closeAction, rateReplyAction, replyAction, returnToBotAction, takeOverAction } from "@/app/actions/inbox";
import { ActionForm } from "@/components/ActionForm";
import { AutoRefresh } from "@/components/AutoRefresh";
import { requireUser } from "@/lib/auth";
import { getConversation } from "@/lib/data/inbox";
import { date, time } from "@/lib/format";
import { CHANNEL, CONV_STATUS, DELIVERY, HANDOFF_REASON } from "@/lib/labels";
import { can } from "@/lib/permissions";

type ToolCall = { name: string; input: unknown; output: string; isError?: boolean };
const TOOL_LABEL: Record<string, string> = {
  search_knowledge: "بحث في المعرفة", handoff_to_human: "تحويل لموظف", check_availability: "بحث عن أوقات متاحة",
  book_appointment: "حجز موعد", list_my_appointments: "مواعيد العميل", cancel_appointment: "إلغاء موعد", reschedule_appointment: "نقل موعد",
  list_my_invoices: "فواتير العميل", report_payment: "تسجيل ادعاء دفع",
};

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const c = await getConversation(user.business.id, id);
  if (!c) notFound();
  const tz = user.business.timezone;
  const canRate = can(user.role, "analytics:view");
  const [label, cls] = CONV_STATUS[c.status];
  const Btn = ({ action, children, ghost }: { action: (f: FormData) => Promise<void>; children: React.ReactNode; ghost?: boolean }) => (
    <form action={action}><input type="hidden" name="id" value={c.id} /><button className={`btn sm${ghost ? " ghost" : ""}`}>{children}</button></form>
  );

  return (
    <>
      <AutoRefresh ms={4000} />
      <div className="inline" style={{ justifyContent: "space-between" }}>
        <div>
          <Link href="/dashboard/inbox" className="small">→ كل المحادثات</Link>
          <h1 style={{ margin: "4px 0 0" }}>{c.customer ?? c.phone ?? "عميل"}</h1>
          <span className={`st ${cls}`}>{label}</span>
          {c.channel && <span className="tag">{CHANNEL[c.channel] ?? c.channel}</span>}
          {c.phone && <span className="small mute" dir="ltr"> {c.phone}</span>}
          {c.assignedName && <span className="small mute"> · مع {c.assignedName}</span>}
        </div>
        <div className="inline">
          {(c.status === "bot" || c.status === "needs_human") && <Btn action={takeOverAction}>استلم المحادثة</Btn>}
          {c.status !== "bot" && <Btn action={returnToBotAction} ghost>أعدها للوكيل</Btn>}
          {c.status !== "closed" && <Btn action={closeAction} ghost>إغلاق</Btn>}
        </div>
      </div>

      {c.openHandoffs.map((h) => (
        <p key={h.id} className="msg err" style={{ margin: 0 }}>
          <b>{HANDOFF_REASON[h.reason] ?? h.reason}:</b> {h.summary}
        </p>
      ))}

      <section className="card thread">
        {c.messages.map((m) => {
          const at = new Date(m.createdAt);
          const tools = (m.toolCalls as ToolCall[] | null) ?? [];
          return (
            <div key={m.id} className={`tm ${m.role}`}>
              <small>{m.role === "customer" ? "العميل" : m.role === "agent" ? "الوكيل" : m.role === "staff" ? "موظف" : "النظام"} · {date(at, tz)} {time(at, tz)}</small>
              <div className="bubble">{m.body}</div>
              {m.deliveryStatus && (
                <small className={m.deliveryStatus === "failed" ? "dlv-failed" : undefined}>
                  {DELIVERY[m.deliveryStatus] ?? m.deliveryStatus}{m.deliveryError ? `: ${m.deliveryError}` : ""}
                </small>
              )}
              {canRate && m.role === "agent" && (
                <form action={rateReplyAction} className="rate" aria-label="قيّم رد الوكيل">
                  <input type="hidden" name="messageId" value={m.id} />
                  <button name="rating" value="1" aria-pressed={c.ratings.get(m.id) === 1} title="رد جيد">👍</button>
                  <button name="rating" value="-1" aria-pressed={c.ratings.get(m.id) === -1} title="رد يحتاج تحسيناً">👎</button>
                </form>
              )}
              {tools.length > 0 && (
                <details className="tools">
                  <summary>استخدم {tools.length} {tools.length === 1 ? "أداة" : "أدوات"}</summary>
                  {tools.map((t, i) => (
                    <div key={i} className="tool">
                      <b>{TOOL_LABEL[t.name] ?? t.name}</b> <code dir="ltr">{JSON.stringify(t.input)}</code>
                      <pre>{t.output}</pre>
                    </div>
                  ))}
                </details>
              )}
            </div>
          );
        })}
      </section>

      {c.status !== "closed" ? (
        <section className="card">
          <ActionForm action={replyAction} submit="إرسال الرد" pendingLabel="جارٍ الإرسال…">
            <input type="hidden" name="id" value={c.id} />
            <label>ردك على العميل<span className="hint">إرسال رد يستلم المحادثة ويوقف الوكيل حتى تعيدها له.{c.channel === "whatsapp" ? " يُرسل الرد إلى واتساب العميل." : ""}</span>
              <textarea id="reply-body" name="body" required maxLength={2000} style={{ minHeight: 80 }} />
            </label>
          </ActionForm>
        </section>
      ) : <p className="mute">المحادثة مغلقة. إن كتب العميل مجدداً تُفتح محادثة جديدة.</p>}
    </>
  );
}
