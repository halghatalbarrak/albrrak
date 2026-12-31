"use client";

import { trackKey } from "@/lib/muddakir-track-key";
import { useState } from "react";
import type { SupervisorRow } from "@/server/muddakir-enrollment";
import { Button, Modal, ui } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { fill, num } from "@/lib/ui-format";
import { useMuddakirText } from "@/i18n/useMuddakirText";
import { EnrollSearch } from "./EnrollSearch";
import { newDraft, PositionEditor, PositionSummary, resolveDraft, useMushafMap, type PositionDraft } from "./PositionEditor";
import s from "./huffaz.module.css";

export interface EnrollPrefill { studentId: string; track: number | null; supervisorId: string }
export type Post = (body: Record<string, unknown>, okMsg: string, url?: string) => Promise<string | null>;


/** «إلحاق حافظ»: الطالب والمسار ونمط اللقاء والمشرف، وموضعه إن كان له محفوظٌ سابق. */
export function EnrollSheet({ prefill, tracks, supervisors, post, onClose }: { prefill: EnrollPrefill | null; tracks: number[]; supervisors: SupervisorRow[]; post: Post; onClose: () => void }) {
  const t = useT("muddakir");
  const { supervisorLoadLabel } = useMuddakirText();
  const tn = useT("muddakirNotices"), locale = useLocale();
  const [studentId, setStudentId] = useState(prefill?.studentId ?? "");
  const [track, setTrack] = useState(prefill?.track && tracks.includes(prefill.track) ? prefill.track : tracks[0]!);
  const [delivery, setDelivery] = useState<"IN_PERSON" | "REMOTE">("IN_PERSON");
  const [supervisorId, setSupervisorId] = useState(prefill?.supervisorId ?? "");
  const [known, setKnown] = useState(false);
  const [draft, setDraft] = useState<PositionDraft>(() => newDraft());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { map, failed } = useMushafMap(known);
  const choice = map ? resolveDraft(map, draft) : null;

  const save = async () => {
    setBusy(true); setError(null);
    let problem = await post({ action: "enroll", studentId, deliveryMode: delivery, track, supervisorId: supervisorId || undefined }, t("enrolledDone"));
    if (!problem && known && choice) problem = await post({ studentId, start: true, fromNas: draft.fromNas, page: choice.page, memorized: choice.ranges }, t("enrolledDone"), "/api/muddakir/position");
    setBusy(false);
    if (problem) setError(problem); else onClose();
  };

  return (
    <Modal open sheet onClose={onClose} title={t("enrollNew")}
      footer={<Button type="button" style={{ width: "100%" }} disabled={busy || !studentId || (known && (!choice || !!choice.problem))} onClick={() => void save()}>{busy ? t("loading") : t("enroll")}</Button>}>
      <div className={s.form}>
        <EnrollSearch studentId={studentId} onSelect={setStudentId} />
        <label className={c.field}>{t("track")}
          <select value={track} onChange={(e) => setTrack(Number(e.target.value))}>
            {tracks.map((x) => <option key={x} value={x}>{t(trackKey(x))}</option>)}
          </select>
        </label>
        <label className={c.field}>{t("colDelivery")}
          <select value={delivery} onChange={(e) => setDelivery(e.target.value as "IN_PERSON" | "REMOTE")}>
            <option value="IN_PERSON">{t("deliveryInPerson")}</option>
            <option value="REMOTE">{t("deliveryRemote")}</option>
          </select>
        </label>
        <label className={c.field}>{t("enrollSupervisor")}
          <select value={supervisorId} onChange={(e) => setSupervisorId(e.target.value)}>
            <option value="">{t("noSupervisor")}</option>
            {supervisors.filter((x) => !x.full).map((x) => <option key={x.id} value={x.id}>{x.name} ({x.admin ? fill(tn("adminLoad"), { n: num(x.load, locale) }) : supervisorLoadLabel(x.load, x.max)})</option>)}
          </select>
        </label>
        <label className={c.check} style={{ minHeight: 44 }}>
          <input type="checkbox" checked={known} onChange={(e) => { setKnown(e.target.checked); setDraft(newDraft()); }} />
          {t("hasMemorized")} · {t("direction")}
        </label>
        {known && (
          <div data-testid="enroll-position" className={s.form}>
            {!map && <p style={{ margin: 0, color: failed ? ui.color.danger : ui.color.muted }}>{t(failed ? "loadFailed" : "loading")}</p>}
            {map && <PositionEditor map={map} draft={draft} onChange={setDraft} />}
            {map && choice && !choice.problem && <PositionSummary map={map} choice={choice} />}
          </div>
        )}
        {error && <p role="alert" className={c.error} style={{ margin: 0 }}>{error}</p>}
      </div>
    </Modal>
  );
}
