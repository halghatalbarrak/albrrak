"use client";

import { useState, type ReactNode } from "react";
import type { Role } from "@prisma/client";
import { Modal } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { formatPhoneForDisplay } from "@/lib/phone";
import { fill } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import { computeAge } from "@/server/age-policy";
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

export function RolesDialog({ user, ...p }: Props) {
  const { me } = useMe();
  const t = useT("usersList");
  const [v, setV] = useState<RoleChoice>({ roles: user.roles, staff: user.muddakirStaff });
  const caps = muddakirCaps(me?.roles ?? [], me?.muddakirStaff ?? []);
  const children = user.linkedChildren;
  const isGuardian = v.roles.includes("GUARDIAN");
  const age = user.birthDate ? computeAge(new Date(user.birthDate), new Date()) : null;
  const isStudent = v.roles.includes("STUDENT");
  const canStudent = user.roles.includes("STUDENT") || (age !== null && age >= 13);
  const flip = (r: Role) => setV((x) => ({ ...x, roles: x.roles.includes(r) ? x.roles.filter((y) => y !== r) : [...x.roles, r] }));

  return (
    <Dialog {...p} title={fill(t("rolesTitle"), { name: user.name || t("noName") })} action={t("save")}
      run={() => ({ method: "PATCH", url: `/api/admin/users/${user.id}`, body: { roles: v.roles, ...(caps.canEdit ? { muddakirRoles: v.staff } : {}) } })}>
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
              <label className={c.check}><input type="checkbox" checked={isStudent} disabled={!canStudent} onChange={() => flip("STUDENT")} />{t("rSTUDENT")}</label>
              <div className={c.sub}>{t(canStudent ? "studentHint" : age === null ? "studentNoBirth" : "studentUnder13")}</div>
            </>
          )}
        </section>
      )}
      <RoleFields value={v} onChange={setV} hafiz={user.isMuddakirHafiz} />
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
