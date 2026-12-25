"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useLocale, useT } from "@/i18n/useT";
import { GAPS, RECITERS, REPEATS, type Gap } from "@/lib/mushaf/audio";
import type { AyahRange } from "@/lib/mushaf/marks";
import { player } from "@/lib/mushaf/player";
import { useFormat } from "@/i18n/useFormat";
import { fill, num } from "@/lib/ui-format";
import { SURAH_AYAH_COUNTS } from "@/server/quran-ordinal";
import c from "./mushaf.module.css";

export const usePlayer = () => useSyncExternalStore(player.subscribe, player.get, player.server);

const SURAHS = Array.from({ length: 114 }, (_, i) => i + 1);

/** شريط الاستماع أسفل المصحف: التشغيل والتنقّل، والقارئ والتكرار والمهلة والمقطع. */
export function Listen({ studentId, range, onRange, open, onOpen }: {
  studentId: string; range: AyahRange; onRange: (r: AyahRange) => void;
  /** الإعدادات مفتوحة. */
  open: boolean; onOpen: (open: boolean) => void;
}) {
  const { surahName } = useFormat();
  const t = useT("mushaf");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const p = usePlayer();
  useEffect(() => { player.use(studentId); }, [studentId]);

  const busy = p.status === "playing" || p.status === "loading" || p.status === "gap";
  const main = () => { if (busy) player.pause(); else if (p.status === "idle") player.start(range); else player.resume(); };
  const at = p.at ?? { surah: range.fromSurah, ayah: range.fromAyah };
  const times = (x: number) => (x === 0 ? t("repeatOn") : n(x));
  const gapText = (g: Gap) => (g === 0 ? t("gapNone") : g === "same" ? t("gapSame") : fill(t("gapSeconds"), { n: n(g) }));

  const end = (key: "from" | "to", surah: number, ayah: number) => {
    const r = { ...range, [`${key}Surah`]: surah, [`${key}Ayah`]: Math.min(ayah, SURAH_AYAH_COUNTS[surah]!) } as AyahRange;
    // آخرٌ قبل أوّل ⟵ يصير المقطع آيةً واحدة.
    if (r.toSurah < r.fromSurah || (r.toSurah === r.fromSurah && r.toAyah < r.fromAyah)) {
      if (key === "from") { r.toSurah = r.fromSurah; r.toAyah = r.fromAyah; } else { r.fromSurah = r.toSurah; r.fromAyah = r.toAyah; }
    }
    player.stop();
    onRange(r);
  };
  const bound = (key: "from" | "to") => {
    const surah = range[`${key}Surah`], ayah = range[`${key}Ayah`];
    return (
      <fieldset className={c.bound}>
        <legend>{t(key === "from" ? "rangeFrom" : "rangeTo")}</legend>
        <select aria-label={`${t(key === "from" ? "rangeFrom" : "rangeTo")} — ${t("pickSurah")}`} value={surah} onChange={(e) => end(key, Number(e.target.value), 1)}>
          {SURAHS.map((s) => <option key={s} value={s}>{n(s)} — {surahName(s)}</option>)}
        </select>
        <select aria-label={`${t(key === "from" ? "rangeFrom" : "rangeTo")} — ${t("pickAyah")}`} value={ayah} onChange={(e) => end(key, surah, Number(e.target.value))}>
          {Array.from({ length: SURAH_AYAH_COUNTS[surah]! }, (_, i) => <option key={i} value={i + 1}>{n(i + 1)}</option>)}
        </select>
      </fieldset>
    );
  };

  return (
    <div className={c.listen} data-testid="listen">
      {open && (
        <div className={c.options}>
          <label className={c.wide}>{t("reciter")}
            <select value={p.options.reciter} onChange={(e) => player.setOptions({ reciter: e.target.value })}>{RECITERS.map((r) => <option key={r.id} value={r.id}>{r[locale]}</option>)}</select>
          </label>
          <label>{t("ayahRepeat")}
            <select value={p.options.ayahRepeat} onChange={(e) => player.setOptions({ ayahRepeat: Number(e.target.value) })}>{REPEATS.map((x) => <option key={x} value={x}>{times(x)}</option>)}</select>
          </label>
          <label>{t("rangeRepeat")}
            <select value={p.options.rangeRepeat} onChange={(e) => player.setOptions({ rangeRepeat: Number(e.target.value) })}>{REPEATS.map((x) => <option key={x} value={x}>{times(x)}</option>)}</select>
          </label>
          <label className={c.wide}>{t("gap")}
            <select value={String(p.options.gap)} onChange={(e) => player.setOptions({ gap: GAPS.find((g) => String(g) === e.target.value)! })}>{GAPS.map((g) => <option key={String(g)} value={String(g)}>{gapText(g)}</option>)}</select>
          </label>
          {bound("from")}{bound("to")}
        </div>
      )}
      {p.status === "failed" && <p role="alert">{t("listenFailed")}</p>}
      {p.status !== "failed" && <p role="status">{fill(t("ayahOf"), { surah: surahName(at.surah), ayah: n(at.ayah) })}{p.status === "gap" ? ` · ${t("yourTurn")}` : p.status === "loading" ? " …" : ""}</p>}
      <div className={c.controls} dir="rtl">
        <button type="button" className={c.btn} disabled={!p.at} onClick={() => player.step(-1)}>{t("prevAyah")}</button>
        <button type="button" className={`${c.btn} ${c.play}`} data-testid="listen-play" onClick={main}>{t(busy ? "pause" : p.status === "failed" ? "retry" : "play")}</button>
        <button type="button" className={c.btn} disabled={!p.at} onClick={() => player.step(1)}>{t("nextAyah")}</button>
        <button type="button" className={c.btn} aria-expanded={open} onClick={() => onOpen(!open)}>{t("options")}</button>
      </div>
    </div>
  );
}
