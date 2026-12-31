"use client";

import { useParams } from "next/navigation";

import type { PledgeDoc } from "@/server/muddakir-pledge";
import { SignatureView } from "@/components/Pledge";
import s from "@/components/pledge.module.css";
import { AppShell } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { dirFor } from "@/lib/locale";
import { makkahDayDate } from "@/lib/makkah-day";
import { bothCalendars, fill } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";

/** مستند التعهّد: للحافظ صاحبه ولإدارة المنصّة ومدير مُدَّكِر. يُحفظ PDF من نافذة الطباعة. */
export default function PledgePage() {
  const { id } = useParams<{ id: string }>();
  const { me } = useMe();
  const t = useT("pledge"), td = useDataText();
  const locale = useLocale();
  const { data, state } = useLoad<PledgeDoc>(`/api/muddakir/pledge?id=${encodeURIComponent(id)}`);
  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} isHafiz={me?.isMuddakirHafiz} userName={me?.name} noHero title={t("title")}>
      <div className={`${c.acts} no-print`}>
        <button type="button" className={c.btn} onClick={() => window.history.back()}>{t("back")}</button>
        {data && <button type="button" className={c.btnPrimary} onClick={() => window.print()}>{t("pdf")}</button>}
      </div>
      {data && <p className={`${c.sub} no-print`}>{t("pdfHint")}</p>}
      {!data ? <p role={state === "failed" ? "alert" : undefined} className={c.sub}>{t(state === "failed" ? "notFound" : "loading")}</p> : (
        <article className={s.doc} lang={data.locale} dir={dirFor(data.locale)} data-testid="pledge-doc">
          <h1>{t(`kind_${data.kind}`)}</h1>
          <p>{td(data.text)}</p>
          <p><b>{t("name")}:</b> {td(data.name)}</p>
          <div><b>{t("signature")}</b><br /><SignatureView strokes={data.strokes} label={t("signature")} /></div>
          <p>{fill(t("signedOn"), { date: bothCalendars(makkahDayDate(new Date(data.signedAt)), locale) })}</p>
        </article>
      )}
    </AppShell>
  );
}
