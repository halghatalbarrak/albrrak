"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useT } from "@/i18n/useT";
import s from "./manage.module.css";

export type RowAction =
  | { label: string; href: string }
  | { label: string; onSelect: () => void; danger?: boolean };

/**
 * زرّ «⋯» الواحد لإجراءات الصفّ أو البطاقة. القائمة ثابتةٌ على الشاشة (fixed) فلا يقصّها
 * تمرير الجدول. مجموعات الإجراءات يفصلها خطّ، والفارغة تُهمَل.
 */
export function RowMenu({ groups, name, defaultOpen = false, label }: { groups: RowAction[][]; name: string; defaultOpen?: boolean; label?: string }) {
  const t = useT("appshell");
  const [open, setOpen] = useState(defaultOpen);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const shown = groups.filter((g) => g.length > 0);

  useEffect(() => { if (defaultOpen) button.current?.scrollIntoView({ block: "center" }); }, [defaultOpen]);

  useLayoutEffect(() => {
    if (!open || !button.current || !menu.current) { setPlace(null); return; }
    const b = button.current.getBoundingClientRect();
    const m = menu.current.getBoundingClientRect();
    const rtl = getComputedStyle(button.current).direction === "rtl";
    const left = rtl ? b.left : b.right - m.width;
    const below = b.bottom + 4 + m.height <= window.innerHeight;
    setPlace({ top: below ? b.bottom + 4 : Math.max(8, b.top - m.height - 4), left: Math.min(Math.max(8, left), window.innerWidth - m.width - 8) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      const at = e.target as Node;
      if (!menu.current?.contains(at) && !button.current?.contains(at)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    const away = () => setOpen(false);
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", away);
    // تمرير الصفحة يُبعد القائمة عن زرّها، فتُغلق.
    const timer = setTimeout(() => window.addEventListener("scroll", away, true), 300);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", away);
      window.removeEventListener("scroll", away, true);
      clearTimeout(timer);
    };
  }, [open]);

  if (!shown.length) return null;
  return (
    <>
      <button ref={button} type="button" className={s.dots} aria-label={label ?? t("actions")} title={name} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>⋯</button>
      {open && (
        <div ref={menu} role="menu" aria-label={name} className={s.menu} style={place ?? { visibility: "hidden", top: 0, left: 0 }}>
          {shown.map((group, i) => (
            <div key={i} className={s.menuGroup}>
              {group.map((a) => "href" in a
                ? <Link key={a.label} role="menuitem" href={a.href}>{a.label}</Link>
                : <button key={a.label} type="button" role="menuitem" className={a.danger ? s.bad : undefined} onClick={() => { setOpen(false); a.onSelect(); }}>{a.label}</button>)}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
