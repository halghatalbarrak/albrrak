"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { arNum } from "@/lib/format";
import { useT } from "@/i18n/useT";
import { BackIcon, Ring } from "./parts";
import css from "./hafiz.module.css";

interface Props {
  title: string;
  range: string | null;
  value: number;
  total: number;
  hint: string | null;
  linking: string | null;
  /** «أخطأت» و«تراجع» وعدد الأخطاء: للحفظ الجديد وحده، فلا حدث لها في غيره. */
  mistakes?: { count: number; onWrong: () => void; onUndo: () => void };
  onTap: () => void;
  onClose: () => void;
  children?: ReactNode;
}

/** شاشة التكرار فوق الصفحة. كلّ ضغطةٍ تُحفظ على الجهاز، فتعمل بلا اتّصال. زرّ رجوع الجوال يغلقها. */
export function CountScreen({ title, range, value, total, hint, linking, mistakes, onTap, onClose, children }: Props) {
  const t = useT("muddakir");
  const close = useRef(onClose);
  close.current = onClose;
  const circle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    circle.current?.focus({ preventScroll: true });
    // مدخلٌ في سجلّ التصفّح: رجوع الجوال يعيد إلى الخطوات بدل الخروج من الصفحة.
    window.history.pushState({ count: true }, "");
    const onPop = () => close.current();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") window.history.back(); };
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
      opener?.focus({ preventScroll: true });
    };
  }, []);

  const back = () => window.history.back();
  const complete = value >= total;
  return createPortal(
    <div className={`${css.theme} ${css.count}`} role="dialog" aria-modal="true" aria-label={title} dir="rtl">
      <div className={css.countIn}>
        <div className={css.countHead}>
          <button type="button" className={css.back} onClick={back} aria-label={t("countBack")}><BackIcon /></button>
          <h2>{title}</h2>
        </div>
        {range && <p className={css.countRange}>{range}</p>}
        <button ref={circle} type="button" className={css.circle} onClick={onTap}
          aria-label={`${t("repAria")} — ${arNum(value)} ${t("loadWord")} ${arNum(total)}`}>
          <Ring value={value} total={total} stroke={6.5}>
            <span className={css.circleNum} aria-live="polite">
              <strong>{value === 0 ? t("countStart") : arNum(value)}</strong>
              <span>{t("loadWord")} {arNum(total)}</span>
            </span>
          </Ring>
        </button>
        <p className={css.hint}>{complete ? t("countComplete") : t("countHow")}</p>
        <p className={css.hintSub}>{complete ? "" : hint}</p>
        <div className={css.push} />
        {children}
        {linking && <div className={css.tile}><b>{t("linkingAyah")}: {linking}</b>{t("linkingAyahDo")}</div>}
        {complete && <button type="button" className={css.finish} onClick={back}>{t("countBack")}</button>}
        {mistakes && (
          <>
            <div className={css.countActions}>
              <button type="button" className={css.wrong} onClick={mistakes.onWrong}>{t("erred")}</button>
              <button type="button" className={css.undo} onClick={mistakes.onUndo}>{t("undo")}</button>
            </div>
            <p className={css.hintSub}>{t("repErrorsLabel")}: {arNum(mistakes.count)}</p>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
