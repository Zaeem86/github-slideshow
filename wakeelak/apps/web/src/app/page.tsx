import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";

export default async function Home() {
  const user = await getCurrentUser();
  return (
    <>
      <header className="top">
        <div className="in">
          <Link href="/" className="logo">وكيلك</Link>
          <nav>
            {user ? (
              <Link href="/dashboard" className="btn">لوحة التحكم</Link>
            ) : (
              <>
                <Link href="/login" className="link">تسجيل الدخول</Link>
                <Link href="/signup" className="btn">ابدأ مجاناً</Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main>
        <section className="hero">
          <div>
            <h1>موظف ذكي يرد على عملائك، يحجز مواعيدهم، ويذكّرهم بفواتيرهم</h1>
            <p className="lead">اربط واتساب وموقعك، أضف خدماتك وأسعارك وساعات عملك، ودع وكلاء «وكيلك» يتولون الرد على مدار الساعة، مع تحويل أي حالة حساسة لك مباشرة.</p>
            <Link href="/signup" className="btn">أنشئ حساب محلك</Link>
          </div>
          <div className="card bubbles" aria-label="مثال محادثة">
            <div className="b c">أبي موعد بكرة العصر لقص وسشوار</div>
            <div className="b a">أكيد! متاح عندنا 4:00 و4:30 و5:30. أي وقت يناسبك؟</div>
            <div className="b c">4:30</div>
            <div className="b a">تم الحجز مع سارة الساعة 4:30، وسأذكّرك قبل الموعد بيوم وبساعتين.</div>
            <p className="small mute" style={{ margin: 0 }}>مثال توضيحي</p>
          </div>
        </section>
        <section className="feat">
          <div className="card"><h3>وكيل الردود</h3><p className="mute">يجيب عن الأسعار والخدمات وساعات العمل من معلومات محلك فقط، ولا يخترع.</p></div>
          <div className="card"><h3>وكيل المواعيد</h3><p className="mute">يعرض الأوقات المتاحة، يحجز ويعدّل ويلغي، ويذكّر العميل قبل موعده.</p></div>
          <div className="card"><h3>وكيل الفواتير</h3><p className="mute">تذكيرات متدرجة قبل وبعد تاريخ الاستحقاق مع رابط دفع مباشر.</p></div>
        </section>
      </main>
    </>
  );
}
