"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { StudentEditData } from "@/server/students";
import { Modal, Skeleton, DateInput } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import type { CircleOption, Row } from "./page";

export type DialogKind = "edit" | "transfer" | "suspend" | "expel" | "delete" | "reading";

interface Props { row: Row; circles: CircleOption[]; canReveal: boolean; onClose: () => void; onDone: () => void }

/** نوافذ إجراءات الطالب. كلّ نافذةٍ تُركَّب عند فتحها فتبدأ فارغة. */
export function StudentDialog({ kind, ...p }: Props & { kind: DialogKind }) {
  switch (kind) {
    case "edit": return <EditDialog {...p} />;
    case "reading": return <ReadingDialog {...p} />;
    default: return <ActionDialog kind={kind} {...p} />;
  }
}

/** ينفّذ طلباً ثمّ يُغلق النافذة، أو يعرض رسالة الخادم فيها. */
function useSend(onClose: () => void, onDone: () => void) {
  const t = useT("studentsList");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (url: string, method: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    const res = await apiFetch(url, { method, body }).catch(() => null);
    setBusy(false);
    if (res?.ok) { onClose(); onDone(); return; }
    const j = (await res?.json().catch(() => null)) as { error?: string } | null | undefined;
    setError(j?.error ?? t("failed"));
  };
  return { busy, error, send };
}

function Frame({ title, error, onClose, action, children }: { title: string; error: string | null; onClose: () => void; action: ReactNode; children: ReactNode }) {
  const t = useT("studentsList");
  return (
    <Modal open onClose={onClose} title={title} footer={<>{action}<button type="button" className={c.btn} onClick={onClose}>{t("cancel")}</button></>}>
      <div className={c.form}>
        {children}
        {error && <p className={c.error} role="alert" style={{ margin: 0 }}>{error}</p>}
      </div>
    </Modal>
  );
}

function ActionDialog({ kind, row, circles, onClose, onDone }: Props & { kind: "transfer" | "suspend" | "expel" | "delete" }) {
  const t = useT("studentsList");
  const { busy, error, send } = useSend(onClose, onDone);
  const [circleId, setCircleId] = useState("");
  const [reason, setReason] = useState("");
  const [returnAt, setReturnAt] = useState("");
  const [sure, setSure] = useState(false);

  const label = t({ transfer: "aTransfer", suspend: "aSuspend", expel: "aExpel", delete: "aDelete" }[kind]);
  const ready = kind === "transfer" ? !!circleId : kind === "suspend" ? !!reason.trim() : kind === "expel" ? !!reason.trim() && sure : true;
  const run = () => {
    if (kind === "delete") return send(`/api/admin/students/${row.id}`, "DELETE");
    const extra = kind === "transfer" ? { circleId } : kind === "suspend" ? { reason, returnAt: returnAt || undefined } : { reason };
    return send(`/api/admin/students/${row.id}/actions`, "POST", { action: kind, ...extra });
  };

  return (
    <Frame title={`${label}: ${row.name}`} error={error} onClose={onClose}
      action={<button type="button" className={kind === "expel" || kind === "delete" ? c.btnDanger : c.btnPrimary} disabled={busy || !ready} onClick={() => void run()}>{busy ? t("saving") : label}</button>}>
      {kind === "transfer" && (
        <label className={c.field}>{t("toCircle")}
          <select value={circleId} onChange={(e) => setCircleId(e.target.value)}>
            <option value="">{t("choose")}</option>
            {circles.filter((x) => !x.isDisabled && x.nameAr !== row.circle && (!x.gender || x.gender === row.gender)).map((x) => <option key={x.id} value={x.id}>{x.nameAr}</option>)}
          </select>
        </label>
      )}
      {(kind === "suspend" || kind === "expel") && (
        <label className={c.field}>{t("reason")}<textarea value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      )}
      {kind === "suspend" && <label className={c.field}>{t("returnAt")}<DateInput value={returnAt} onChange={(e) => setReturnAt(e.target.value)} /></label>}
      {kind === "expel" && <label className={c.check}><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />{t("expelConfirm")}</label>}
      {kind === "delete" && <p className={c.note}>{t("deleteText")}</p>}
    </Frame>
  );
}

function ReadingDialog({ row, circles, onClose, onDone }: Props) {
  const t = useT("studentsList");
  const { busy, error, send } = useSend(onClose, onDone);
  const [fluent, setFluent] = useState(false);
  const [circleId, setCircleId] = useState("");
  const [notes, setNotes] = useState("");
  const submit = () => send(`/api/students/${row.id}/reading-test`, "POST", { readsFluently: fluent, notes, circleId: fluent ? undefined : circleId });
  return (
    <Frame title={`${t("aReadingTest")}: ${row.name}`} error={error} onClose={onClose}
      action={<button type="button" className={c.btnPrimary} disabled={busy || !notes.trim() || (!fluent && !circleId)} onClick={() => void submit()}>{t(busy ? "saving" : "submitTest")}</button>}>
      <label className={c.check}><input type="checkbox" checked={fluent} onChange={(e) => setFluent(e.target.checked)} />{t("fluent")}</label>
      {!fluent && (
        <label className={c.field}>{t("primerCircle")}
          <select value={circleId} onChange={(e) => setCircleId(e.target.value)}>
            <option value="">{t("choose")}</option>
            {circles.filter((x) => !x.isDisabled).map((x) => <option key={x.id} value={x.id}>{x.nameAr}</option>)}
          </select>
        </label>
      )}
      <label className={c.field}>{t("examNotes")}<textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
    </Frame>
  );
}

const LISTS = ["schoolStage", "idType", "familyStatus", "entityType"] as const;
type ListKey = (typeof LISTS)[number];

function EditDialog({ row, canReveal, onClose, onDone }: Props) {
  const t = useT("studentsList");
  const { busy, error, send } = useSend(onClose, onDone);
  const [data, setData] = useState<StudentEditData | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [v, setV] = useState<Record<ListKey | "emergencyName" | "emergencyPhone", string> | null>(null);
  const [idNumber, setIdNumber] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await apiFetch(`/api/admin/students/${row.id}`).catch(() => null);
      if (!res?.ok) { setLoadFailed(true); return; }
      const s = ((await res.json()) as { student: StudentEditData }).student;
      setData(s);
      setV({
        schoolStage: s.schoolStage ?? "", idType: s.profile?.idType ?? "", familyStatus: s.profile?.familyStatus ?? "", entityType: s.profile?.entityType ?? "",
        emergencyName: s.emergencyName ?? "", emergencyPhone: s.emergencyPhone ?? "",
      });
    })();
  }, [row.id]);

  const reveal = async () => {
    const res = await apiFetch(`/api/students/${row.id}/reveal-id`, { method: "POST" }).catch(() => null);
    if (res?.ok) setIdNumber(((await res.json()) as { nationalId: string }).nationalId);
  };
  const save = () => {
    if (!data || !v) return;
    // الخادم يهمل الحقول الثلاثة قبل تشغيل ترحيلها.
    void send(`/api/admin/students/${row.id}`, "PATCH", v);
  };

  return (
    <Frame title={`${t("aEdit")}: ${row.name}`} error={error ?? (loadFailed ? t("failed") : null)} onClose={onClose}
      action={<button type="button" className={c.btnPrimary} disabled={busy || !v} onClick={save}>{t(busy ? "saving" : "save")}</button>}>
      {!data || !v ? !loadFailed && <Skeleton height={220} /> : (
        <>
          <div className={c.note}>
            {t("idNumber")}: <bdi dir="ltr" data-testid="id-number">{idNumber ?? data.idMasked ?? t("idNone")}</bdi>{" "}
            {canReveal && data.idMasked && !idNumber && <button type="button" className={c.link} onClick={() => void reveal()}>{t("idShow")}</button>}
            {canReveal && data.idMasked && <div className={c.sub}>{t("idLogged")}</div>}
          </div>
          <div className={c.two}>
            {LISTS.filter((k) => k === "schoolStage" || data.profile).map((k) => (
              <label key={k} className={c.field}>{t(k)}
                <select value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })}>
                  <option value="">{t("choose")}</option>
                  {/* قيمةٌ قديمة ليست في القائمة تبقى ظاهرةً فلا يمحوها الحفظ */}
                  {[...new Set([v[k], ...data.options[k]])].filter(Boolean).map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </label>
            ))}
          </div>
          <label className={c.field}>{t("emergencyName")}<input value={v.emergencyName} onChange={(e) => setV({ ...v, emergencyName: e.target.value })} /></label>
          <label className={c.field}>{t("emergencyPhone")}<input dir="ltr" type="tel" value={v.emergencyPhone} onChange={(e) => setV({ ...v, emergencyPhone: e.target.value })} /></label>
        </>
      )}
    </Frame>
  );
}
