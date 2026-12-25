"use client";

import { useCallback, useEffect, useState } from "react";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { player } from "@/lib/mushaf/player";
import { posKey, type PastSpot } from "@/lib/mushaf/marks";
import { useFormat } from "@/i18n/useFormat";
import { bothCalendars, fill, num } from "@/lib/ui-format";
import { MushafButton } from "./MushafButton";
import s from "./spots.module.css";

/** «مواضع أخطائي»: كلّ موضعٍ بتاريخه، يُفتح مظلَّلاً، ويُعلَّم أنّه رُوجع. `fold`: تُجلب عند فتحها. */
export function MistakeSpots({ studentId, fold = false, mine = studentId === "me" }: { studentId: string; fold?: boolean; mine?: boolean }) {
  const { surahName } = useFormat();
  const t = useT("mushaf");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const [open, setOpen] = useState(!fold);
  const [spots, setSpots] = useState<PastSpot[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const res = await apiFetch(`/api/mushaf/marks?studentId=${encodeURIComponent(studentId)}`).catch(() => null);
    if (res?.ok) setSpots(((await res.json()) as { spots: PastSpot[] }).spots); else setFailed(true);
  }, [studentId]);
  useEffect(() => { if (open) void load(); }, [open, load]);

  const review = async (p: PastSpot) => {
    setBusy(posKey(p));
    const res = await apiFetch("/api/mushaf/marks", { method: "POST", body: { action: "review", studentId, surah: p.surah, ayah: p.ayah, word: p.word } }).catch(() => null);
    setBusy(null);
    if (!res?.ok) { setFailed(true); return; }
    const { reviewed } = (await res.json()) as { reviewed: string };
    setSpots((all) => all && all.map((x) => (posKey(x) === posKey(p) ? { ...x, reviewed } : x)));
  };

  const row = (p: PastSpot) => (
    <li key={posKey(p)} className={s.row} data-testid="mistake-spot">
      <div>
        <b>{fill(t(p.word ? "wordOf" : "ayahOf"), { surah: surahName(p.surah), ayah: n(p.ayah), word: n(p.word) })}</b>
        <span className={c.sub}>
          <span className={p.kind === "ERROR" ? s.error : s.hesitation}>{t(`kind${p.kind}`)}</span>
          {[bothCalendars(p.last, locale), fill(t("spotPage"), { n: n(p.page) }), ...(p.times > 1 ? [fill(t("spotTimes"), { n: n(p.times) })] : []), ...(p.reviewed ? [fill(t("reviewed"), { date: bothCalendars(p.reviewed, locale) })] : [])].join(" · ")}
        </span>
      </div>
      <div className={s.acts}>
        <MushafButton label={t("spotOpen")} className={c.btn} focus={p} />
        {/* يبدأ الصوت من الضغطة نفسها: الجوّال يمنعه بعدها */}
        <MushafButton label={t("listen")} className={c.btn} focus={p} studentId={studentId} listen
          onOpen={() => { player.use(studentId); player.start({ fromSurah: p.surah, fromAyah: p.ayah, toSurah: p.surah, toAyah: p.ayah }); }} />
        {!p.reviewed && <button type="button" className={c.btn} disabled={busy === posKey(p)} onClick={() => void review(p)}>{t("reviewIt")}</button>}
      </div>
    </li>
  );
  const left = spots?.filter((p) => !p.reviewed) ?? [], reviewed = spots?.filter((p) => p.reviewed) ?? [];
  const body = failed ? <p role="alert" className={c.error}>{t("spotsFailed")} <button type="button" className={c.btn} onClick={() => void load()}>{t("retry")}</button></p>
    : !spots ? <p className={c.sub}>…</p>
    : (
      <>
        {left.length === 0 && <p className={c.sub}>{t("spotsNone")}</p>}
        <ul className={s.list}>{left.map(row)}</ul>
        {reviewed.length > 0 && <details className={s.more}><summary>{fill(t("showReviewed"), { n: n(reviewed.length) })}</summary><ul className={s.list}>{reviewed.map(row)}</ul></details>}
      </>
    );
  const title = t(mine ? "mySpots" : "spotsTitle");
  return fold
    ? <details className={s.fold} data-testid="mistake-spots" onToggle={(e) => { if (e.target === e.currentTarget && e.currentTarget.open) setOpen(true); }}><summary>{title}</summary>{open && body}</details>
    : <section className={s.fold} data-testid="mistake-spots"><h2>{title}</h2>{body}</section>;
}
