import type { CSSProperties, ReactNode } from "react";

import s from "./paper.module.css";

/** ورقة التصميم: ترويسةٌ بنفسجيّة بالشعار، وتحتها المحتوى. */
export function Paper({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <div className={s.paper}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <header className={s.head}><span><img src="/png/logo.png" alt="" /></span><div><h2>{title}</h2><p>{sub}</p></div></header>
      <div className={s.body}>{children}</div>
    </div>
  );
}

export const Hadith = ({ text, by }: { text: string; by: string }) => <p className={s.hadith} style={{ margin: 0 }}>{text}<small>{by}</small></p>;

export function Tiles({ items }: { items: ([string, string] | null)[] }) {
  const shown = items.filter((x) => x !== null);
  return shown.length ? <div className={s.tiles} style={{ "--n": shown.length } as CSSProperties}>{shown.map(([value, label]) => <div key={label}><b>{value}</b><span>{label}</span></div>)}</div> : null;
}
