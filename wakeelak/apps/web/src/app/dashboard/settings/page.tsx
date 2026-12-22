import { headers } from "next/headers";
import { saveSettings } from "@/app/actions/dashboard";
import { CopyButton } from "@/components/CopyButton";
import { ActionForm } from "@/components/ActionForm";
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
    </>
  );
}
