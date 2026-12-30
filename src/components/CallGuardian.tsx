"use client";

import { useState } from "react";
import { Modal } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useDataText } from "@/i18n/useDataText";
import { useT } from "@/i18n/useT";
import { telLink, type GuardianToCall } from "@/lib/call-link";
import { fill } from "@/lib/ui-format";
import s from "./guardian-message.module.css";

/** «اتصال» بجانب زرّ مراسلة وليّ الأمر وحده، فلا يراه إلّا من يراسل. وليٌّ واحد: يتّصل فوراً. وأكثر: يختار. وبلا رقمٍ لا يظهر. */
export function CallGuardian({ guardians, about }: { guardians: readonly GuardianToCall[]; about?: string }) {
  const t = useT("guardianMessage");
  const td = useDataText();
  const [open, setOpen] = useState(false);
  const people = guardians.flatMap((g) => { const href = telLink(g.phone); return href ? [{ ...g, href }] : []; });
  if (!people.length) return null;
  const cls = `${c.btn} ${s.tap}`;
  if (people.length === 1) return <a className={cls} href={people[0]!.href} aria-label={fill(t("callName"), { name: people[0]!.name || about || "" })}>{t("call")}</a>;
  return (
    <>
      <button type="button" className={cls} aria-haspopup="dialog" onClick={() => setOpen(true)}>{t("call")}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={t("callWho")} footer={<button type="button" className={cls} onClick={() => setOpen(false)}>{t("cancel")}</button>}>
        <div className={s.people}>
          {people.map((p, i) => (
            <a key={i} className={`${c.btn} ${s.person}`} href={p.href} onClick={() => setOpen(false)}>
              <b>{p.name}</b><span className={c.sub}>{p.relation ? td(p.relation) : t("noRelation")}</span>
            </a>
          ))}
        </div>
      </Modal>
    </>
  );
}
