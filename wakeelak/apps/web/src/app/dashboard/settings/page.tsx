import { headers } from "next/headers";
import { saveSettings } from "@/app/actions/dashboard";
import { connectWhatsAppAction, disconnectWhatsAppAction, rotateCalendarAction, toggleRemindersAction } from "@/app/actions/channels";
import { calendarToken, whatsappChannel } from "@/lib/data/channels";
import { saveInvoiceSettingsAction } from "@/app/actions/invoices";
import { invoiceTemplateBodies } from "@wakeelak/channels";
import { CopyButton } from "@/components/CopyButton";
import { ActionForm } from "@/components/ActionForm";
import { deleteAccountAction } from "@/app/actions/account";
import { Denied } from "@/components/Denied";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/data/business";
import { can } from "@/lib/permissions";
import { CURRENCIES, TIMEZONES } from "@/lib/validation";

export const metadata = { title: "الإعدادات — وكيلك" };

export default async function SettingsPage() {
  const user = await requireUser();
  if (!can(user.role, "settings:edit")) return <Denied />;
  const b = await getBusiness(user.business.id);
  if (!b) return <Denied />;
  const h = await headers();
  const origin = process.env.APP_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const snippet = `<script src="${origin}/widget.js" data-business="${b.id}" async></script>`;
  const [wa, calToken] = await Promise.all([whatsappChannel(b.id), calendarToken(b.id)]);
  const icsUrl = `${origin}/api/calendar/${calToken}.ics`;
  const webhookUrl = `${origin}/api/webhooks/whatsapp`;
  return (
    <>
      <h1>إعدادات المحل</h1>
      <section className="card" style={{ maxWidth: 720 }}>
        <ActionForm action={saveSettings} submit="حفظ الإعدادات" keepOnSuccess>
          <div className="grid2">
            <label>اسم المحل<input id="s-name" name="name" defaultValue={b.name} required minLength={2} maxLength={80} /></label>
            <label>نوع النشاط<input id="s-type" name="type" defaultValue={b.type} required minLength={2} maxLength={80} /></label>
            <label>هاتف المحل<input id="s-phone" name="phone" defaultValue={b.phone ?? ""} dir="ltr" inputMode="tel" placeholder="+9665…" /></label>
            <label>العملة
              <select id="s-currency" name="currency" defaultValue={b.currency} dir="ltr">
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label>المنطقة الزمنية
              <select id="s-timezone" name="timezone" defaultValue={b.timezone} dir="ltr">
                {TIMEZONES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            <label>أسلوب الوكيل
              <select id="s-tone" name="tone" defaultValue={b.tone}>
                <option value="friendly">ودّي</option>
                <option value="formal">رسمي</option>
              </select>
            </label>
          </div>
          <label>تعليمات إضافية للوكيل<span className="hint">مثال: لا تعطِ خصومات، ووجّه أسئلة العرائس إلى منى.</span>
            <textarea id="s-instructions" name="agentInstructions" defaultValue={b.agentInstructions ?? ""} maxLength={2000} />
          </label>
        </ActionForm>
      </section>
      <section className="card" style={{ maxWidth: 720 }}>
        <h2>ودجت الموقع</h2>
        <p className="mute">الصق هذا السطر قبل <code dir="ltr">&lt;/body&gt;</code> في موقعك، فيظهر زر المحادثة في الزاوية ويرد الوكيل على الزوار.</p>
        <pre className="snippet" id="widget-snippet" dir="ltr">{snippet}</pre>
        <div className="inline">
          <CopyButton text={snippet} />
          <a className="btn ghost" href={`/w/${b.id}`} target="_blank" rel="noreferrer">جرّب النافذة</a>
        </div>
      </section>

      <section className="card" style={{ maxWidth: 720 }} id="whatsapp">
        <h2>واتساب للأعمال</h2>
        {wa?.active ? (
          <>
            <p><span className="st ok">مربوط</span> <b dir="ltr">{wa.displayName ?? wa.externalId}</b></p>
            <p className="mute">يرد الوكيل على رسائل هذا الرقم، وتُرسل منه التذكيرات بالقوالب المعتمدة.</p>
            <form action={disconnectWhatsAppAction}><button className="btn danger sm">فصل الرقم</button></form>
          </>
        ) : (
          <>
            <p className="mute" style={{ marginTop: 0 }}>
              من حسابك في Meta for Developers (WhatsApp ← API Setup) انسخ <b>Phone number ID</b> و<b>رمز وصول دائم</b> (System User token).
              نتحقق منهما مع واتساب قبل الحفظ، ويُخزّن الرمز مشفراً.
            </p>
            <ActionForm action={connectWhatsAppAction} submit="ربط الرقم">
              <div className="grid2">
                <label>Phone number ID<input id="wa-id" name="phoneNumberId" required dir="ltr" inputMode="numeric" autoComplete="off" /></label>
                <label>لغة القوالب<input id="wa-lang" name="templateLanguage" defaultValue="ar" dir="ltr" required /></label>
              </div>
              <label>رمز الوصول<input id="wa-token" name="token" type="password" required dir="ltr" autoComplete="off" /></label>
            </ActionForm>
          </>
        )}
        <details style={{ marginTop: 12 }}>
          <summary>إعداد Webhook والقوالب في Meta</summary>
          <ol className="small" style={{ lineHeight: 1.9 }}>
            <li>Callback URL: <code dir="ltr">{webhookUrl}</code> ، وVerify token هو قيمة <code dir="ltr">WHATSAPP_VERIFY_TOKEN</code> على الخادم. اشترك في حقل <code dir="ltr">messages</code>.</li>
            <li>أنشئ قالبين من فئة Utility باللغة العربية:
              <br /><code dir="ltr">appointment_24h</code>: «مرحباً {"{{1}}"}، تذكير بموعدك لـ{"{{2}}"} في {"{{4}}"} {"{{3}}"}. للإلغاء أو التغيير رد على هذه الرسالة.»
              <br /><code dir="ltr">appointment_2h</code>: «مرحباً {"{{1}}"}، موعدك لـ{"{{2}}"} في {"{{4}}"} اليوم الساعة {"{{3}}"}. نراك قريباً!»</li>
            <li>ولتذكيرات الفواتير أربعة قوالب:
              {Object.entries(invoiceTemplateBodies()).map(([name, body]) => <span key={name}><br /><code dir="ltr">{name}</code>: «{body}»</span>)}</li>
            <li>واتساب يسمح بالرد الحر خلال 24 ساعة من آخر رسالة للعميل فقط؛ بعدها تُرسل القوالب وحدها.</li>
          </ol>
        </details>
      </section>

      <section className="card" style={{ maxWidth: 720 }}>
        <h2>تذكيرات المواعيد</h2>
        <p className="mute" style={{ marginTop: 0 }}>رسالة واتساب قبل الموعد بيوم وقبله بساعتين. يستطيع العميل إيقافها بكتابة «إيقاف».</p>
        <form action={toggleRemindersAction} className="inline">
          <input type="hidden" name="enabled" value={b.remindersEnabled ? "0" : "1"} />
          <span className={`st ${b.remindersEnabled ? "ok" : "warn"}`}>{b.remindersEnabled ? "مفعّلة" : "موقوفة"}</span>
          <button className="btn ghost sm">{b.remindersEnabled ? "إيقاف التذكيرات" : "تفعيل التذكيرات"}</button>
        </form>
      </section>

      <section className="card" style={{ maxWidth: 720 }} id="invoices">
        <h2>الفواتير والدفع</h2>
        <ActionForm action={saveInvoiceSettingsAction} submit="حفظ" keepOnSuccess>
          <label>تعليمات الدفع<span className="hint">تظهر في صفحة كل فاتورة: اسم البنك، الآيبان، اسم المستفيد…</span>
            <textarea id="pay-instructions" name="paymentInstructions" defaultValue={b.paymentInstructions ?? ""} maxLength={1000} placeholder={"بنك الراجحي\nالآيبان: SA00 0000 0000 0000 0000 0000\nباسم: صالون لمسة"} />
          </label>
          <label className="inline" style={{ fontWeight: 400 }}>
            <input type="checkbox" name="invoiceReminders" defaultChecked={b.invoiceRemindersEnabled} style={{ width: "auto", margin: 0, minHeight: 0 }} />
            إرسال تذكيرات الفواتير على واتساب (قبل الاستحقاق بـ7 أيام و3 أيام، يومه، وبعده بـ3 أيام)
          </label>
        </ActionForm>
      </section>

      <section className="card" style={{ maxWidth: 720 }}>
        <h2>اشتراك التقويم</h2>
        <p className="mute" style={{ marginTop: 0 }}>أضف هذا الرابط في Google Calendar (من رابط URL) أو Apple أو Outlook لترى المواعيد في تقويمك. يتحدث تلقائياً كل بضع ساعات حسب التطبيق.</p>
        <pre className="snippet" id="ics-url" dir="ltr">{icsUrl}</pre>
        <div className="inline">
          <CopyButton text={icsUrl} />
          <form action={rotateCalendarAction}><button className="btn ghost">تغيير الرابط</button></form>
        </div>
        <p className="hint">من يملك الرابط يرى المواعيد. غيّره إن شاركته بالخطأ.</p>
      </section>

      {can(user.role, "account:delete") && (
        <section className="card" style={{ maxWidth: 720 }}>
          <h2>بياناتك والحساب</h2>
          <p className="mute" style={{ marginTop: 0 }}>بياناتك ملكك: حمّل نسخة كاملة منها (العملاء، المحادثات، المواعيد، الفواتير، المعرفة) بصيغة JSON في أي وقت.</p>
          <a className="btn ghost" href="/api/account/export" download>تحميل كل البيانات</a>
          <details className="danger-zone">
            <summary>حذف المحل نهائياً</summary>
            <p className="hint">يُحذف المحل وكل بياناته وحسابات فريقه، ويُلغى الاشتراك. لا يمكن التراجع. حمّل نسخة من بياناتك أولاً.</p>
            <ActionForm action={deleteAccountAction} submit="احذف المحل نهائياً" pendingLabel="جارٍ الحذف…" danger>
              <label htmlFor="del-confirm">اكتب اسم المحل للتأكيد: <b>{user.business.name}</b></label>
              <input id="del-confirm" name="confirm" autoComplete="off" required />
            </ActionForm>
          </details>
        </section>
      )}
    </>
  );
}
