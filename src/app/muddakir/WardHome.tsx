"use client";

import { arNum } from "@/lib/format";
import { useFormat } from "@/i18n/useFormat";
import { Badge } from "@/components/ui";
import { useT } from "@/i18n/useT";
import { MushafButton } from "@/components/mushaf/MushafButton";
import { Hero, Steps, type Gami } from "./parts";
import css from "./hafiz.module.css";

interface WardBound { fromJuz: number; toJuz: number; fromSurah: number; fromAyah: number; toSurah: number; toAyah: number }
export interface WardView {
  dayDate: string; phase: "TATHBIT" | "PERMANENT"; degreeNo: number; dailyJuz: number;
  khatmaInDegree: number; cumulativeKhatmat: number; finishedLadder: boolean; status: string;
  wards: WardBound[]; reminderDay: string;
}

/** شاشة ورد التثبيت والورد الدائم (§١٢) بأسلوب شاشة اليوم نفسه. */
export function WardHome({ ward, doneToday, gami, onComplete }: { ward: WardView; doneToday: number; gami?: Gami | null; onComplete: () => void }) {
  const { formatAyah } = useFormat();
  const t = useT("muddakir");
  const tathbit = ward.phase === "TATHBIT";
  const total = ward.wards.length;
  const done = Math.min(doneToday, total);
  return (
    <div className={css.page}>
      <Hero title={tathbit ? t("wardTitle") : t("permanentWardTitle")} done={done} total={total} gami={gami}
        note={ward.finishedLadder ? t("finishedLadderNote") : null}
        lines={[
          ...(tathbit ? [`${t("wardDegree")} ${arNum(ward.degreeNo)} · ${arNum(ward.dailyJuz)} ${t("wardJuzPerDay")}`] : []),
          `${t("wardCumulative")}: ${arNum(ward.cumulativeKhatmat)}${tathbit ? ` · ${t("wardKhatma")} ${arNum(ward.khatmaInDegree + 1)}` : ""}`,
        ]} />
      <h2 className={css.heading}>{t("stepsTitle")}</h2>
      {total === 0 ? <p className={css.strip}>{t("wardNone")}</p> : (
        <Steps finished={done >= total} items={ward.wards.map((w, i) => ({
          key: `ward-${i}`,
          title: `${t("wardJuzRange")} ${arNum(w.fromJuz)}${w.toJuz !== w.fromJuz ? `–${arNum(w.toJuz)}` : ""}`,
          sub: formatAyah(w.fromSurah, w.fromAyah, w.toSurah, w.toAyah),
          done: doneToday > i,
          body: (
            <>
              {/* الفائت يُعرض أوّلاً ليُقضى */}
              {total > 1 && i === 0 && <div><Badge tone="danger">{t("wardMissed")}</Badge></div>}
              <MushafButton ranges={[w]} studentId="me" className={css.btn} />
              <button type="button" className={`${css.btn} ${css.big} ${doneToday > i ? css.quiet : css.main}`} disabled={i !== doneToday} onClick={onComplete}>
                {doneToday > i ? t("wardDone") : t("completeWard")}
              </button>
            </>
          ),
        }))} />
      )}
      <p className={css.strip}><strong>{t("meetingReminder")}:</strong> {t("meetingWard")}</p>
    </div>
  );
}
