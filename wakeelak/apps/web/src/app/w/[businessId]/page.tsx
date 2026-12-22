import { notFound } from "next/navigation";
import { z } from "zod";
import { widgetBusiness } from "@/lib/data/widget";
import { WidgetChat } from "./WidgetChat";

export const metadata = { title: "محادثة" };

/** نافذة المحادثة داخل iframe على موقع المحل (يضيفها widget.js). */
export default async function WidgetPage({ params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  if (!z.string().uuid().safeParse(businessId).success) notFound();
  const b = await widgetBusiness(businessId);
  if (!b) notFound();
  return <WidgetChat businessId={b.id} businessName={b.name} />;
}
