import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { translateMsg, type T } from "@wakeelak/i18n";
import { enterSupportAction } from "@/app/actions/support";
import { requireUser } from "@/lib/auth";
import { diagnose, platformChecks, type Check } from "@/lib/data/diagnosis";
import { activeGrant } from "@/lib/data/support";
import { formatter } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { mayTouch } from "@/lib/data/platform-team";
import { platformCan } from "@/lib/platform";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("adm.diagnose"), robots: { index: false } };
}
export const dynamic = "force-dynamic";

function Checks({ list, t }: { list: Check[]; t: T }) {
  return (
    <ul className="checks">
      {list.map((c) => (
        <li key={c.id} className={c.level} data-check={c.id}>
          <span>{t(`diag.level.${c.level}`)}</span>
          <div dir="auto">{translateMsg(t, c.text)}{c.fix && <small>{translateMsg(t, c.fix)}</small>}</div>
        </li>
      ))}
    </ul>
  );
}

export default async function DiagnosisPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (user.support || !platformCan(user.platform, "support")) notFound();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id) || !(await mayTouch(user.platform!, id))) notFound();
  const [result, platform, grant] = await Promise.all([diagnose(id), platformChecks(), activeGrant(id)]);
  if (!result || result.business.internal) notFound();
  const { t, locale } = await getT();
  const { dateTime } = formatter(locale);
  return (
    <main className="main admin">
      <p><Link href="/admin">{t("diag.back")}</Link></p>
      <h1>{t("diag.title", { business: result.business.name })}</h1>
      {result.owner && <p className="mute">{t("diag.owner")}: {result.owner.name} · <a href={`mailto:${result.owner.email}`} dir="ltr">{result.owner.email}</a></p>}

      <section className="card" style={{ maxWidth: 760 }}>
        <h2>{t("diag.why")}</h2>
        <Checks list={result.checks} t={t} />
      </section>

      <section className="card" style={{ maxWidth: 760 }}>
        <h2>{t("diag.system.h")}</h2>
        <Checks list={platform} t={t} />
      </section>

      <section className="card" style={{ maxWidth: 760 }}>
        <h2>{t("sup.access.h")}</h2>
        {grant ? (
          <>
            <p>{t("sup.access.on", { time: dateTime(grant.expiresAt, user.business.timezone) })}</p>
            <form action={enterSupportAction}><input type="hidden" name="id" value={id} /><button className="btn">{t("diag.access.open")}</button></form>
          </>
        ) : <p className="hint" style={{ margin: 0 }}>{t("diag.access.none")}</p>}
      </section>
    </main>
  );
}
