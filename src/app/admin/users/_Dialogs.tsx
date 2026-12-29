"use client";

import { useState, type ReactNode } from "react";
import type { Role } from "@prisma/client";
import { Modal } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { formatPhoneForDisplay } from "@/lib/phone";
import { fill, num } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import { useLoad } from "@/lib/useLoad";
import { computeAge } from "@/server/age-policy";
import type { AccountRecords } from "@/server/end-student";
import { RoleFields, type RoleChoice } from "./_RoleFields";
import { muddakirCaps } from "./_roles";
import type { Row } from "./page";

interface Props { user: Row; onClose: () => void; onDone: (note?: string) => void }

function Dialog({ title, action, danger, ready = true, run, onClose, onDone, children }: Omit<Props, "user"> & {
  title: string; action: string; danger?: boolean; ready?: boolean; children: ReactNode;
  run: () => { method: string; url: string; body?: unknown } | null;
}) {
  const t = useT("usersList");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    const req = run();
    if (!req) { onClose(); return; }
    setBusy(true);
    setError(null);
    const res = await apiFetch(req.url, { method: req.method, body: req.body }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { error?: string; muddakirError?: string; muddakir?: { requested?: string[] } } | null | undefined;
    setBusy(false);
    if (!res?.ok || j?.muddakirError) { setError(j?.muddakirError ?? j?.error ?? t("failed")); return; }
    onClose();
    onDone(j?.muddakir?.requested?.length ? t("sent") : undefined);
  };
  return (
    <Modal open onClose={onClose} title={title} footer={
      <>
        <button type="button" className={danger ? c.btnDanger : c.btnPrimary} disabled={busy || !ready} onClick={() => void go()}>{busy ? t("saving") : action}</button>
        <button type="button" className={c.btn} onClick={onClose}>{t("cancel")}</button>
      </>
    }>
      <div className={c.form}>
        {children}
        {error && <p className={c.error} role="alert" style={{ margin: 0 }}>{error}</p>}
      </div>
    </Modal>
  );
}

/** ما في الحساب من سجلّات، ليُعرف قبل تغييره. */
function Records({ user }: { user: Row }) {
  const t = useT("usersList");
  const locale = useLocale();
  const { data, state, retry } = useLoad<AccountRecords>(`/api/admin/users/${user.id}`);
  if (!data) return state === "failed" ? <p className={c.error}>{t("recFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p> : <p className={c.sub}>{t("recLoading")}</p>;
  const all = Object.entries(data.counts) as [keyof AccountRecords["counts"], number][];
  const has = all.filter(([, x]) => x !== 0);
  return (
    <section className={c.section} data-testid="records">
      <h3>{t("records")}</h3>
      <div className={c.badges}>
        {data.hafiz && <span className={c.badge}>{t("recHafiz")}</span>}
        {data.student && !data.hafiz && <span className={c.badge}>{t("rSTUDENT")}</span>}
        {has.map(([k, x]) => <span key={k} className={c.badge}>{t(`rec_${k}`)}: <b>{num(x, locale)}</b></span>)}
      </div>
      {!has.length && <p className={c.sub}>{t("recNone")}</p>}
      {data.lastDay && <p className={c.sub}>{t("recLast")} <bdi dir="ltr">{data.lastDay}</bdi></p>}
    </section>
  );
}

export function RecordsDialog({ user, onClose }: Props) {
  const t = useT("usersList");
  return (
    <Modal open onClose={onClose} title={`${t("aRecords")}: ${user.name || t("noName")}`} footer={<button type="button" className={c.btn} onClick={onClose}>{t("close")}</button>}>
      <div className={c.form}><Records user={user} /></div>
    </Modal>
  );
}

export function DisableDialog({ user, ...p }: Props) {
  const t = useT("usersList");
  return (
    <Dialog {...p} title={`${t("aDisable")}: ${user.name || t("noName")}`} action={t("aDisable")} run={() => ({ method: "PATCH", url: `/api/admin/users/${user.id}`, body: { isActive: false } })}>
      <p className={c.note}>{t("disableText")}</p>
      {user.isMuddakirHafiz && <p className={c.note}>{t("disableHafiz")}</p>}
      <Records user={user} />
    </Dialog>
  );
}

export function RolesDialog({ user, ...p }: Props) {
  const { me } = useMe();
  const t = useT("usersList");
  const [v, setV] = useState<RoleChoice>({ roles: user.roles, staff: user.muddakirStaff.slice(0, 1) });
  const [end, setEnd] = useState(false);
  const caps = muddakirCaps(me?.roles ?? [], me?.muddakirStaff ?? []);
  const children = user.linkedChildren;
  const isGuardian = v.roles.includes("GUARDIAN");
  const age = user.birthDate ? computeAge(new Date(user.birthDate), new Date()) : null;
  const isStudent = v.roles.includes("STUDENT");
  const canStudent = user.roles.includes("STUDENT") || (age !== null && age >= 13);
  const endNow = () => { setEnd(!end); if (!end) setV((x) => ({ ...x, roles: x.roles.filter((r) => r !== "STUDENT") })); };
  const flip = (r: Role) => setV((x) => ({ ...x, roles: x.roles.includes(r) ? x.roles.filter((y) => y !== r) : [...x.roles, r] }));

  return (
    <Dialog {...p} title={fill(t("rolesTitle"), { name: user.name || t("noName") })} action={t("save")}
      run={() => ({ method: "PATCH", url: `/api/admin/users/${user.id}`, body: { roles: v.roles, ...(caps.canEdit ? { muddakirRoles: v.staff, ...(end ? { endStudent: true } : {}) } : {}) } })}>
      {(children.length > 0 || user.roles.includes("GUARDIAN") || user.isStudent) && (
        <section className={c.section}>
          <h3>{t("beneficiary")}</h3>
          {(children.length > 0 || user.roles.includes("GUARDIAN")) && (
            <>
              <label className={c.check}><input type="checkbox" checked={isGuardian} disabled={children.length > 0 && isGuardian} onChange={() => flip("GUARDIAN")} />{t("rGUARDIAN")}</label>
              {children.length > 0 && <div className={c.sub}>{fill(t("guardianHint"), { names: children.map((x) => x.name).join(" · ") })} {t("guardianLocked")}</div>}
            </>
          )}
          {user.isStudent && (
            <>
              <label className={c.check}><input type="checkbox" checked={isStudent} disabled={!canStudent || end} onChange={() => flip("STUDENT")} />{t("rSTUDENT")}</label>
              <div className={c.sub}>{t(canStudent ? "studentHint" : age === null ? "studentNoBirth" : "studentUnder13")}</div>
              {caps.canEnd && <label className={c.check}><input type="checkbox" checked={end} data-testid="end-student" onChange={endNow} />{t(user.isMuddakirHafiz ? "endHafiz" : "endStudent")}</label>}
              {end && <p className={c.note}>{t("endHint")}</p>}
            </>
          )}
        </section>
      )}
      {user.isStudent && <Records user={user} />}
      {user.muddakirStaff.length > 1 && <p className={c.note}>{t("mTwo")}</p>}
      <RoleFields value={v} onChange={setV} hafiz={user.isMuddakirHafiz && !end} arif={user.roles.includes("ARIF")} />
      <span className={c.sub}>{t("logged")}</span>
    </Dialog>
  );
}

export function EditDialog({ user, ...p }: Props) {
  const t = useT("usersList");
  const shownPhone = user.phone ? formatPhoneForDisplay(user.phone) : "";
  const [name, setName] = useState(user.isNameless ? "" : user.name);
  const [phone, setPhone] = useState(shownPhone);
  return (
    <Dialog {...p} title={t(user.isNameless ? "addName" : "aEdit")} action={t("save")} ready={!!name.trim()}
      run={() => {
        const body = { ...(name.trim() !== user.name ? { name: name.trim() } : {}), ...(phone.trim() && phone.trim() !== shownPhone ? { phone: phone.trim() } : {}) };
        return Object.keys(body).length ? { method: "PATCH", url: `/api/admin/users/${user.id}`, body } : null;
      }}>
      <label className={c.field}>{t("name")}<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className={c.field}>{t("phone")}<input dir="ltr" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
    </Dialog>
  );
}

export function DeleteDialog({ user, ...p }: Props) {
  const t = useT("usersList");
  return (
    <Dialog {...p} title={`${t("aDelete")}: ${user.name || t("noName")}`} action={t("aDelete")} danger run={() => ({ method: "DELETE", url: `/api/admin/users/${user.id}` })}>
      <p className={c.note}>{t("deleteText")}</p>
    </Dialog>
  );
}
