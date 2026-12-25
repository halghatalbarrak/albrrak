import type { TabCount as Count } from "@/server/nav-counts";

import s from "./tab-count.module.css";

/** عدد ما في التبويب: القائمة برقمٍ هادئ، وما ينتظر القرار بشارةٍ بارزة. */
export function TabCount({ count, pendingLabel }: { count?: Count; pendingLabel: string }) {
  if (!count) return null;
  const { n, pending = 0 } = count;
  return (
    <>
      {(n !== undefined || pending === 0) && <span className={s.n} data-testid="tab-count">{n ?? 0}</span>}
      {pending > 0 && <span className={s.pending} title={pendingLabel} data-testid="tab-pending">{pending}</span>}
    </>
  );
}
