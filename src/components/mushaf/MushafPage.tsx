"use client";

import { memo, useEffect, useState } from "react";
import { fontOf, loadPage, type MushafPageData } from "@/lib/mushaf/load";
import { inRange, posKey, type AyahRange, type MarkKind } from "@/lib/mushaf/marks";
import { surahName } from "@/lib/surah-names";
import c from "./mushaf.module.css";

// عنوان السورة في المصحف نفسه، فلا يُترجَم.
const SURAH_WORD = "سورة";

export interface PageMarks { now: ReadonlyMap<string, MarkKind>; past: ReadonlyMap<string, MarkKind> }

/** صفحةٌ من المصحف كلمةً كلمة. لا تعرف التسميع ولا الصوت: تُعطى ما يُظلَّل، والضغطة تصل الحاوي ببيانات الكلمة. */
export const MushafPage = memo(function MushafPage({ page, near, marks, ranges, ayah, failed, retry }: {
  page: number;
  /** الصفحة المعروضة أو جارتها. غيرها خانةٌ فارغة. */
  near: boolean;
  marks: PageMarks;
  /** المقطع المطلوب: ما خرج عنه يبهت. */
  ranges?: AyahRange[];
  /** الآية المقروءة أو المختارة. */
  ayah: string | null;
  failed: string;
  retry: string;
}) {
  const [data, setData] = useState<MushafPageData | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!near || data) return;
    let live = true;
    setError(false);
    loadPage(page).then((d) => { if (live) setData(d); }, () => { if (live) setError(true); });
    return () => { live = false; };
  }, [near, page, data, attempt]);

  if (!near) return null;
  if (error) return <div className={c.state} role="alert"><p>{failed}</p><button type="button" onClick={() => setAttempt(attempt + 1)}>{retry}</button></div>;
  if (!data) return <div className={c.state}><span className={c.spin} aria-hidden /></div>;

  const shade = (s: number, a: number, w: number) => {
    const at = (m: ReadonlyMap<string, MarkKind>) => (w > 0 ? m.get(posKey({ surah: s, ayah: a, word: w })) : undefined) ?? m.get(posKey({ surah: s, ayah: a, word: 0 }));
    const now = at(marks.now);
    if (now) return now === "ERROR" ? c.error : c.hesitation;
    const past = at(marks.past);
    return past ? (past === "ERROR" ? c.pastError : c.pastHesitation) : "";
  };
  const wide = data.w;
  return (
    <div className={c.sheet} data-lines={data.l.length < 15 ? "few" : undefined} style={{ ["--em" as string]: wide }} data-testid={`mushaf-page-${page}`}>
      {data.l.map((l, i) => {
        if ("s" in l) return <div key={i} className={c.surah}><span>{SURAH_WORD} {surahName(l.s)}</span></div>;
        if ("b" in l) return <Basmala key={i} />;
        return (
          <div key={i} className={c.line} style={{ fontFamily: fontOf(page), justifyContent: l.x / wide > 0.9 ? "space-between" : "center" }}>
            {l.w.map(([s, a, w, g], j) => {
              const out = s > 0 && ranges?.length && !ranges.some((r) => inRange({ surah: s, ayah: a }, r));
              return (
                <span key={j} data-s={s || undefined} data-a={a || undefined} data-w={s ? w : undefined} data-line={i + 1}
                  className={`${c.word} ${s ? shade(s, a, w) : ""} ${out ? c.out : ""} ${ayah === `${s}:${a}` ? c.reading : ""}`}>{g}</span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
});

/** بسملة السورة برسم المجمع نفسه من صفحة الفاتحة (خطّها يُحمَّل مع الصفحة). */
function Basmala() {
  const [glyphs, setGlyphs] = useState("");
  useEffect(() => {
    let live = true;
    void loadPage(1).then((d) => {
      const words = d.l.flatMap((l) => ("w" in l ? l.w : [])).filter(([, a, w]) => a === 1 && w > 0);
      if (live) setGlyphs(words.map((w) => w[3]).join(""));
    }, () => {});
    return () => { live = false; };
  }, []);
  return <div className={c.line} style={{ fontFamily: fontOf(1), justifyContent: "center" }}><span className={c.word}>{glyphs}</span></div>;
}
