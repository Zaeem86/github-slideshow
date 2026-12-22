import { notFound } from "next/navigation";
import { UPCOMING } from "@/lib/sections";

export default async function UpcomingSection({ params }: { params: Promise<{ section: string }> }) {
  const s = UPCOMING[(await params).section];
  if (!s) notFound();
  return (
    <section className="card" style={{ maxWidth: 640 }}>
      <span className="st co">{s.phase}</span>
      <h1 style={{ marginTop: 12 }}>{s.label}</h1>
      <p className="mute">{s.text}</p>
      <p className="small mute" style={{ margin: 0 }}>الجداول الخاصة بهذا القسم جاهزة في قاعدة البيانات؛ الواجهة تُبنى في {s.phase}.</p>
    </section>
  );
}
