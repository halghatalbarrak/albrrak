"use client";

import { useState } from "react";
import Link from "next/link";
import type { MuddakirStaffRole, Role } from "@prisma/client";
import c from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { useMe } from "@/lib/useMe";
import { MUDDAKIR_STAFF, STAFF_ROLES, conflicts, isJob, muddakirCaps } from "./_roles";

export interface RoleChoice { roles: Role[]; staff: MuddakirStaffRole[] }

/** الكادر في عمودين، ومُدَّكِر قائمةٌ واحدة (§٦). تُستعمل في النافذة وفي إضافة الكادر. */
export function RoleFields({ value, onChange, hafiz, arif }: { value: RoleChoice; onChange: (v: RoleChoice) => void; hafiz?: boolean; arif?: boolean }) {
  const { me } = useMe();
  const t = useT("usersList");
  const caps = muddakirCaps(me?.roles ?? [], me?.muddakirStaff ?? []);
  const [wantsHafiz, setWantsHafiz] = useState(false);
  const [cleared, setCleared] = useState(false);

  const toggle = (r: Role) => {
    const roles = value.roles.includes(r) ? value.roles.filter((x) => x !== r) : [...value.roles, r];
    setCleared(false);
    // من لا يملك تغيير مُدَّكِر لا تُمسّ وظيفته هنا، ويردّه الخادم إن تعارضت.
    onChange({ roles, staff: caps.canEdit && conflicts(roles, value.staff) ? [] : value.staff });
  };
  const pick = (k: string) => {
    setWantsHafiz(k === "HAFIZ");
    const staff = k === "NONE" || k === "HAFIZ" ? [] : [k as MuddakirStaffRole];
    const clash = conflicts(value.roles, staff);
    setCleared(clash);
    onChange({ roles: clash ? value.roles.filter((r) => !isJob(r)) : value.roles, staff });
  };
  const current = value.staff[0] ?? (wantsHafiz || hafiz ? "HAFIZ" : "NONE");

  return (
    <>
      <section className={c.section}>
        <h3>{t("staff")}</h3>
        <div className={c.roles}>
          {STAFF_ROLES.map((r) => (
            <label key={r} className={c.check}><input type="checkbox" checked={value.roles.includes(r)} onChange={() => toggle(r)} />{t(`r${r}`)}</label>
          ))}
          {/* العريف يعيّنه معلّمه، ويُنزع هنا وحده. */}
          {arif && <label className={c.check}><input type="checkbox" checked={value.roles.includes("ARIF")} onChange={() => toggle("ARIF")} />{t("rARIF")}</label>}
        </div>
      </section>
      <section className={`${c.section} ${c.form}`}>
        <label className={c.field}>{t("muddakir")}
          <select value={current} disabled={!caps.canEdit} data-testid="muddakir-role" onChange={(e) => pick(e.target.value)}>
            {["NONE", "HAFIZ", ...MUDDAKIR_STAFF].map((k) => (
              <option key={k} value={k} disabled={k === "NONE" ? hafiz : k !== "HAFIZ" && !caps.can(k)}>{t(`m${k}`)}</option>
            ))}
          </select>
        </label>
        {!caps.canEdit && <span className={c.sub}>{t("mNoPermission")}</span>}
        {cleared && <p className={c.note}>{t("mExclusive")}</p>}
        {hafiz && <span className={c.sub}>{t("mHafizNow")}</span>}
        {wantsHafiz && !hafiz && <p className={c.note}>{t("mAddHafiz")} <Link className={c.link} href="/admin/muddakir/add-hafiz">{t("mAddHafizLink")}</Link></p>}
      </section>
    </>
  );
}

/** رابطٌ يُنسخ ليُرسَل إلى صاحبه. */
export function CopyLink({ url }: { url: string }) {
  const t = useT("usersList");
  const [copied, setCopied] = useState(false);
  return (
    <div className={c.copy}>
      <input readOnly dir="ltr" value={url} aria-label={t("copy")} onFocus={(e) => e.currentTarget.select()} />
      <button type="button" className={c.btnPrimary} onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))}>{t(copied ? "copied" : "copy")}</button>
    </div>
  );
}
