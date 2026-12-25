"use client";

import { useState } from "react";
import Link from "next/link";
import type { MuddakirOverview } from "@/server/muddakir-overview";
import { Modal } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { spreadHuffaz } from "@/lib/spread-huffaz";
import { fill, num } from "@/lib/ui-format";
import s from "./overview.module.css";

/** «وزّعهم على المشرفين»: المقترح كاملاً قبل التنفيذ، ويُسند كلّ حافظٍ بالمسار نفسه وحدوده. */
export function SpreadSheet({ data, onClose, onDone }: { data: MuddakirOverview; onClose: () => void; onDone: (text: string, bad: boolean) => void }) {
  const t = useT("muddakirOverview");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const [busy, setBusy] = useState(false);
  const plan = spreadHuffaz(data.unassigned, data.supervisors);
  const nameOf = new Map(data.unassigned.map((h) => [h.studentId, h.name]));
  const left = data.unassigned.length - plan.length;

  const go = async () => {
    setBusy(true);
    let done = 0, sent = 0, why = "";
    for (const p of plan) {
      const res = await apiFetch("/api/muddakir", { method: "POST", body: { action: "assign", ...p } }).catch(() => null);
      if (res?.status === 202) sent++;
      else if (res?.ok) done++;
      else why = ((await res?.json().catch(() => null)) as { error?: string } | null | undefined)?.error ?? t("loadFailed");
    }
    const failed = plan.length - done - sent;
    onDone([done > 0 && fill(t("spreadDone"), { n: n(done) }), sent > 0 && fill(t("spreadSent"), { n: n(sent) }), failed > 0 && fill(t("spreadFailed"), { n: n(failed), why })].filter(Boolean).join(" "), failed > 0);
  };

  return (
    <Modal open sheet onClose={onClose} title={t("spreadTitle")} footer={(
      <>
        {plan.length > 0 && <button type="button" className={`${c.btnPrimary} ${s.tap}`} disabled={busy} onClick={() => void go()}>{fill(t("spreadGo"), { n: n(plan.length) })}</button>}
        <Link className={`${c.btn} ${s.tap}`} href="/admin/muddakir?filter=none">{t("spreadHand")}</Link>
      </>
    )}>
      <p style={{ margin: "0 0 12px", lineHeight: 1.8 }}>{t("spreadNote")}</p>
      <ul className={s.spread} data-testid="spread">
        {data.supervisors.map((x) => {
          const mine = plan.filter((p) => p.supervisorId === x.id);
          return mine.length > 0 && <li key={x.id}><b>{x.name}</b> <span className={c.sub}>{n(x.load)} + {n(mine.length)}</span><br />{mine.map((p) => nameOf.get(p.studentId)).join(" · ")}</li>;
        })}
      </ul>
      {left > 0 && <p className={c.note} style={{ marginTop: 12 }}>{fill(t("spreadLeft"), { n: n(left) })}</p>}
    </Modal>
  );
}
