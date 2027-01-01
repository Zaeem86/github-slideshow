import { notFound } from "next/navigation";
import { z } from "zod";
import { dirOf, MESSAGES, toLocale, translator } from "@wakeelak/i18n";
import { I18nProvider } from "@/components/I18n";
import { widgetBusiness } from "@/lib/data/widget";
import { WidgetChat } from "./WidgetChat";

export async function generateMetadata({ params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  const b = z.string().uuid().safeParse(businessId).success ? await widgetBusiness(businessId) : null;
  return { title: translator(toLocale(b?.locale))("widget.title") };
}

/**
 * The chat window inside an iframe on the business's website (added by widget.js).
 * It opens in the business's customer language; the assistant replies in whatever language the visitor writes.
 */
export default async function WidgetPage({ params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  if (!z.string().uuid().safeParse(businessId).success) notFound();
  const b = await widgetBusiness(businessId);
  if (!b) notFound();
  const locale = toLocale(b.locale);
  return (
    <I18nProvider locale={locale} messages={MESSAGES[locale]}>
      <div lang={locale} dir={dirOf(locale)} style={{ height: "100%" }}>
        <WidgetChat businessId={b.id} businessName={b.name} assistantName={b.assistantName} approval={b.approvalMode} />
      </div>
    </I18nProvider>
  );
}
