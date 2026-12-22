import { listKnowledge } from "@wakeelak/agent";
import { addEntryAction, deleteEntryAction, pasteAction } from "@/app/actions/knowledge";
import { ActionForm } from "@/components/ActionForm";
import { TryAgent } from "@/components/TryAgent";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";

export const metadata = { title: "قاعدة المعرفة — وكيلك" };

export default async function KnowledgePage() {
  const user = await requireUser();
  const entries = await listKnowledge(user.business.id);
  const manage = can(user.role, "knowledge:manage");
  return (
    <>
      <div>
        <h1>قاعدة المعرفة</h1>
        <p className="mute">كل ما يحتاج الوكيل معرفته غير الخدمات والأسعار وساعات العمل: الموقع، طرق الدفع، سياسة الإلغاء، العروض، الأسئلة الشائعة. الوكيل لا يجيب إلا مما تكتبه هنا.</p>
      </div>

      <section className="card">
        <h2>جرّب وكيلك</h2>
        <TryAgent />
      </section>

      {manage && (
        <div className="cols" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,340px),1fr))" }}>
          <section className="card">
            <h2>إضافة معلومة</h2>
            <ActionForm action={addEntryAction} submit="إضافة">
              <label>السؤال أو العنوان (اختياري)<input id="k-title" name="title" maxLength={200} placeholder="وين موقعكم؟" /></label>
              <label>المعلومة<textarea id="k-text" name="text" required maxLength={3000} placeholder="نحن في حي النرجس، شارع الأمير…، بجانب…" /></label>
            </ActionForm>
          </section>
          <section className="card">
            <h2>لصق نص طويل</h2>
            <ActionForm action={pasteAction} submit="تقسيم وإضافة">
              <label>الصق محتوى صفحة «من نحن» أو الأسئلة الشائعة<span className="hint">نقسمه إلى فقرات عند كل سطر فارغ.</span>
                <textarea id="k-bulk" name="bulk" required style={{ minHeight: 150 }} />
              </label>
            </ActionForm>
          </section>
        </div>
      )}

      <section className="card">
        <h2>المعلومات المحفوظة ({entries.length})</h2>
        {entries.length === 0 && <p className="empty">لا معلومات بعد. بدونها سيحوّل الوكيل أي سؤال خارج الأسعار والساعات إلى موظف.</p>}
        {entries.map((e) => (
          <div className="row" key={e.id} style={{ alignItems: "flex-start" }}>
            <div>{e.title && <b>{e.title}</b>}<small style={{ whiteSpace: "pre-wrap", color: "var(--ink)" }}>{e.text}</small></div>
            {manage && <form action={deleteEntryAction}><input type="hidden" name="id" value={e.id} /><button className="btn danger sm">حذف</button></form>}
          </div>
        ))}
      </section>
    </>
  );
}
