import Link from "next/link";

export function AuthShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="auth">
      <aside className="side">
        <Link href="/" className="logo">وكيلك</Link>
        <div>
          <h2>موظفك الذكي جاهز خلال دقائق</h2>
          <ul>
            <li>يرد على عملائك على مدار الساعة</li>
            <li>يحجز المواعيد في تقويمك مباشرة</li>
            <li>يذكّر بالفواتير قبل وبعد موعد الدفع</li>
          </ul>
        </div>
        <p className="small" style={{ opacity: 0.8, margin: 0 }}>بياناتك معزولة عن أي محل آخر.</p>
      </aside>
      <main className="form">
        <div>
          <h1>{title}</h1>
          {children}
        </div>
      </main>
    </div>
  );
}
