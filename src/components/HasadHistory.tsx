"use client";

import Link from "next/link";

import type { HasadHistory } from "@/server/muddakir-pledge";
import c from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { fill } from "@/lib/ui-format";

const TONE = { ATTENDED: c.ok, ABSENT: c.no, APOLOGISED: c.warn } as const;

/** بجانب الحافظ، للإدارة ومدير مُدَّكِر: الحصاد الماضي وتعهّده. `absentNow`: حُضِّر غائباً في هذا اليوم. */
export function HasadHistoryBadges({ history: h, absentNow = false }: { history: HasadHistory | undefined; absentNow?: boolean }) {
  const t = useT("pledge");
  if (!h) return null;
  return (
    <span className={c.badges} data-testid="hasad-history">
      {h.last && <span className={`${c.badge} ${TONE[h.last]}`}>{fill(t("last"), { state: t(`s_${h.last}`) })}</span>}
      {h.pledge && <Link className={c.badge} href={`/muddakir/pledge/${h.pledge.id}`}>{t("signed")}</Link>}
      {(h.due || (absentNow && h.pledge)) && <span className={`${c.badge} ${c.no}`}><b>{t("due")}</b></span>}
    </span>
  );
}
