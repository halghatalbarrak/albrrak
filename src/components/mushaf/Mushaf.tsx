"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { Modal } from "@/components/ui/Modal";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { ayahBefore } from "@/lib/mushaf/audio";
import { JUZ_BOUNDS } from "@/lib/juz-bounds";
import { PAGE_COUNT, pageOf, pageStart, type AyahRef } from "@/lib/mushaf/pages";
import { inRange, MARK_KINDS, posKey, toggleMark, type AyahRange, type MarkKind, type MushafMarkAt, type MushafPos, type PastSpot, type TodayMark } from "@/lib/mushaf/marks";
import { player } from "@/lib/mushaf/player";
import { surahName } from "@/lib/surah-names";
import { fill, num } from "@/lib/ui-format";
import { Listen, usePlayer } from "./Listen";
import { MushafPage, type PageMarks } from "./MushafPage";
import c from "./mushaf.module.css";

/** ضغطةٌ على موضعٍ أثناء التسميع. page وline لبرنامجٍ يسجّل الخطأ بالسطر. */
export interface MarkTap { pos: MushafPos; page: number; line: number; kind: MarkKind; now: MarkKind | null }

export interface MushafProps {
  /** ما يُفتح عليه: صفحة، أو أوّل المقطع، أو موضعٌ بعينه. */
  page?: number;
  ranges?: AyahRange[];
  focus?: MushafPos & { kind?: MarkKind };
  title?: string;
  /** يُفتح وشريط الاستماع ظاهر. */
  listen?: boolean;
  /** لإظهار أخطائه السابقة باهتةً. «me» لصاحب الحساب. */
  studentId?: string;
  /** يوم التسميع: السابق ما قبله، وعلاماته نفسها تصل onToday. */
  day?: string;
  onToday?: (marks: TodayMark[]) => void;
  onPage?: (page: number) => void;
  /** التسميع: التظليل القائم، وما يُصنع بكلّ ضغطة. لا يُعطى لمن يقرأ. */
  marking?: { marks: readonly MushafMarkAt[]; onTap: (tap: MarkTap) => void; note?: string | null; closed?: string | null };
  onClose: () => void;
}

const juzOf = (page: number) => { let juz = 1; for (const j of JUZ_BOUNDS) if (pageOf(j.startSurah, j.startAyah) <= page) juz = j.juz; return juz; };
const clamp = (p: number) => Math.min(PAGE_COUNT, Math.max(1, p));

/** المصحف بملء الشاشة: تقليبٌ بالسحب، واختيار السورة والجزء، وتظليل موضع الخطأ والتردّد. */
export function Mushaf({ page: startPage, ranges, focus, title, listen = false, studentId, day, onToday, onPage, marking, onClose }: MushafProps) {
  const t = useT("mushaf");
  const tc = useT("appshell");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  // الموضع المقصود: سورته هي المعروضة ما دام في صفحته، ولو بدأت الصفحة بآخر سورةٍ قبلها.
  const [goal, setGoal] = useState((): AyahRef => focus ?? (ranges?.[0] ? { surah: ranges[0].fromSurah, ayah: ranges[0].fromAyah } : pageStart(clamp(startPage ?? 1))));
  const [start] = useState(() => pageOf(goal.surah, goal.ayah));
  const [page, setPage] = useState(start);
  const [kind, setKind] = useState<MarkKind>("ERROR");
  const [picking, setPicking] = useState(false);
  const [listening, setListening] = useState(listen);
  const [options, setOptions] = useState(false);
  const [chosen, setChosen] = useState<AyahRange | null>(() => (focus ? { fromSurah: focus.surah, fromAyah: focus.ayah, toSurah: focus.surah, toAyah: focus.ayah }
    : ranges?.length ? { fromSurah: ranges[0]!.fromSurah, fromAyah: ranges[0]!.fromAyah, toSurah: ranges.at(-1)!.toSurah, toAyah: ranges.at(-1)!.toAyah } : null));
  const { at: read, status } = usePlayer();
  const [past, setPast] = useState<PastSpot[]>([]);
  const strip = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);

  const go = useCallback((to: number, smooth = false) => {
    const el = strip.current;
    if (el) el.scrollTo({ left: -(clamp(to) - 1) * el.clientWidth, behavior: smooth ? "smooth" : "instant" });
    setPage(clamp(to));
  }, []);
  // الموضع الأوّل، وبقاؤه عند تدوير الجوّال.
  const current = useRef(start);
  const heard = useRef({ onToday, onPage });
  useEffect(() => { heard.current = { onToday, onPage }; });
  useEffect(() => { if (current.current !== page) heard.current.onPage?.(page); current.current = page; }, [page]);
  useEffect(() => {
    const el = strip.current!;
    go(start);
    const seen = new ResizeObserver(() => el.scrollTo({ left: -(current.current - 1) * el.clientWidth, behavior: "instant" }));
    seen.observe(el);
    return () => seen.disconnect();
  }, [go, start]);

  // الآية المقروءة تجلب صفحتها، ولا يُعاد من قلّب بنفسه إلّا مع الآية التالية.
  useEffect(() => { if (read && pageOf(read.surah, read.ayah) !== current.current) go(pageOf(read.surah, read.ayah)); }, [read, go]);
  useEffect(() => () => player.stop(), []);

  // زرّ الرجوع في الجوّال يغلق المصحف وحده، فلا يضيع ما أُدخل تحته.
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    window.history.pushState({ ...(window.history.state as object | null), mushaf: true }, "");
    let open = true;
    const back = (e: PopStateEvent) => { e.stopImmediatePropagation(); open = false; close.current(); };
    window.addEventListener("popstate", back, { capture: true });
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    root.current?.focus();
    return () => {
      window.removeEventListener("popstate", back, { capture: true });
      document.body.style.overflow = scroll;
      if (!open || !(window.history.state as { mushaf?: boolean } | null)?.mushaf) return;
      // الرجوع عمّا أضفناه لا يعني الشاشة التي تحته، فلا يبلغها.
      window.addEventListener("popstate", (e) => e.stopImmediatePropagation(), { capture: true, once: true });
      window.history.back();
    };
  }, []);

  useEffect(() => {
    if (!studentId) return;
    let live = true;
    void apiFetch(`/api/mushaf/marks?studentId=${encodeURIComponent(studentId)}${day ? `&before=${day}` : ""}`).then(async (r) => {
      if (!r.ok || !live) return;
      const got = (await r.json()) as { spots: PastSpot[]; today: TodayMark[] };
      if (!live) return;
      setPast(got.spots);
      heard.current.onToday?.(got.today);
    }).catch(() => {});
    return () => { live = false; };
  }, [studentId, day]);

  const shades = useMemo((): PageMarks => ({
    now: new Map([...(marking?.marks ?? []), ...(focus?.kind ? [{ ...focus, kind: focus.kind }] : [])].map((m) => [posKey(m), m.kind])),
    past: new Map(past.map((m) => [posKey(m), m.kind])),
  }), [marking?.marks, focus, past]);

  const heardRange = chosen ?? pageRange(page);
  const tap = (e: MouseEvent) => {
    const d = (e.target as HTMLElement).closest<HTMLElement>("[data-s]")?.dataset;
    if (!d) return;
    if (!marking && listening) { // القراءة من الآية المضغوطة
      const from = { surah: Number(d.s), ayah: Number(d.a) };
      const range = inRange(from, heardRange) ? heardRange : { ...pageRange(page), fromSurah: from.surah, fromAyah: from.ayah };
      setChosen(range);
      player.start(range, from);
    }
    if (!marking || marking.closed) return;
    const pos = { surah: Number(d.s), ayah: Number(d.a), word: Math.max(0, Number(d.w)) };
    marking.onTap({ pos, page, line: Number(d.line), kind, now: toggleMark(marking.marks, pos, kind).now });
  };
  const key = (e: React.KeyboardEvent) => {
    if (picking) return;
    if (e.key === "Escape") onClose();
    if (e.key === "ArrowLeft" || e.key === "PageDown") go(page + 1, true);
    if (e.key === "ArrowRight" || e.key === "PageUp") go(page - 1, true);
  };

  const at = pageOf(goal.surah, goal.ayah) === page ? goal : pageStart(page);
  const pick = (to: AyahRef) => { setGoal(to); go(pageOf(to.surah, to.ayah)); setPicking(false); };
  const count = (k: MarkKind) => marking!.marks.filter((m) => m.kind === k).length;
  if (typeof document === "undefined") return null;
  return createPortal(
    <div ref={root} className={c.root} role="dialog" aria-modal="true" aria-label={title ?? t("title")} tabIndex={-1} onKeyDown={key} data-testid="mushaf">
      <div className={c.bar}>
        <button type="button" className={c.btn} onClick={onClose}>{tc("close")}</button>
        <h2><button type="button" aria-expanded={picking} onClick={() => setPicking(true)} data-testid="mushaf-where">
          {title ?? fill(t("surah"), { name: surahName(at.surah) })} ▾
          <small>{title ? `${fill(t("surah"), { name: surahName(at.surah) })} · ` : ""}{fill(t("where"), { page: n(page), juz: n(juzOf(page)) })}</small>
        </button></h2>
        {/* التقليب بالأزرار لمن لا يسحب. التالية يساراً في كلّ اللغات كالمصحف. */}
        <div className={c.turn} dir="rtl">
          <button type="button" className={c.btn} aria-label={t("prevFace")} disabled={page === 1} onClick={() => go(page - 1, true)}>→</button>
          <button type="button" className={c.btn} aria-label={t("nextFace")} disabled={page === PAGE_COUNT} onClick={() => go(page + 1, true)}>←</button>
        </div>
      </div>

      <div ref={strip} className={`${c.pages} ${(marking && !marking.closed) || (!marking && listening) ? c.pick : ""}`} data-keep-digits onClick={tap}
        onScroll={(e) => { const el = e.currentTarget; const p = clamp(Math.round(Math.abs(el.scrollLeft) / el.clientWidth) + 1); if (p !== page) setPage(p); }}>
        {SLOTS.map((p) => (
          <section key={p} className={c.slot} aria-hidden={p !== page} aria-label={fill(t("faceNo"), { n: n(p) })}>
            <MushafPage page={p} near={Math.abs(p - page) <= 1} marks={shades} ranges={ranges} ayah={read && status !== "idle" ? `${read.surah}:${read.ayah}` : null} failed={t("loadFailed")} retry={t("retry")} />
          </section>
        ))}
      </div>

      {listening && <Listen studentId={studentId ?? "me"} range={heardRange} onRange={(r) => { setChosen(r); go(pageOf(r.fromSurah, r.fromAyah)); }} open={options} onOpen={setOptions} />}
      <div className={c.foot}>
        <button type="button" className={c.btn} aria-pressed={listening} data-testid="listen-toggle" onClick={() => { if (listening) player.stop(); setListening(!listening); }}>{t("listen")}</button>
        {marking && (
          marking.closed ? <p role="status">{marking.closed}</p> : (
            <>
              {MARK_KINDS.map((k) => (
                <button key={k} type="button" className={`${c.kind} ${k === "ERROR" ? c.kindError : c.kindHesitation}`} aria-pressed={kind === k} data-testid={`mark-${k}`} onClick={() => setKind(k)}>
                  {t(`kind${k}`)} {n(count(k))}
                </button>
              ))}
              <p role="status">{marking.note ?? t("howToMark")}</p>
            </>
          )
        )}
      </div>

      <Modal open={picking} onClose={() => setPicking(false)} title={t("goTo")}>
        <div className={c.picker}>
          <label>{t("pickSurah")}
            <select value={at.surah} onChange={(e) => pick({ surah: Number(e.target.value), ayah: 1 })}>
              {SURAHS.map((s) => <option key={s} value={s}>{n(s)} — {surahName(s)}</option>)}
            </select>
          </label>
          <label>{t("pickJuz")}
            <select value={juzOf(page)} onChange={(e) => { const j = JUZ_BOUNDS[Number(e.target.value) - 1]!; pick({ surah: j.startSurah, ayah: j.startAyah }); }}>
              {JUZ_BOUNDS.map((j) => <option key={j.juz} value={j.juz}>{n(j.juz)}</option>)}
            </select>
          </label>
        </div>
      </Modal>
    </div>,
    document.body,
  );
}

/** من أوّل آيةٍ في الصفحة إلى آخرها. */
const pageRange = (page: number): AyahRange => {
  const from = pageStart(page), to = page < PAGE_COUNT ? ayahBefore(pageStart(page + 1))! : { surah: 114, ayah: 6 };
  return { fromSurah: from.surah, fromAyah: from.ayah, toSurah: to.surah, toAyah: to.ayah };
};
const SLOTS = Array.from({ length: PAGE_COUNT }, (_, i) => i + 1);
const SURAHS = Array.from({ length: 114 }, (_, i) => i + 1);
