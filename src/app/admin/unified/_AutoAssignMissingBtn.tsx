"use client";

import { useState } from "react";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { fill, num } from "@/lib/ui-format";
import type { Student } from "./_types";
import c from "./unified.module.css";

/** تنبيهٌ بمن لا مسار لهم، وزرّ تعيينه لهم دفعةً واحدة. */
export function AutoAssignMissingBtn({ students, circleId, onDone }: { students: Student[] | null; circleId: string; onDone: () => void }) {
  const t = useT("unified");
  const locale = useLocale();
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const count = (students ?? []).filter((s) => s.noTrack).length;
  if (count === 0) return null;

  const run = async () => {
    setState("busy");
    const res = await apiFetch(`/api/circles/${circleId}/auto-assign-missing-tracks`, { method: "POST" }).catch(() => null);
    setState(res?.ok ? "idle" : "failed");
    if (res?.ok) onDone();
  };
  return (
    <div className={c.bulk}>
      <span>{fill(t("noTrackCount"), { n: num(count, locale) })}</span>
      <button type="button" className={c.btn} disabled={state === "busy"} onClick={() => void run()}>{t(state === "busy" ? "saving" : "assignTracks")}</button>
      {state === "failed" && <span className={c.neg}>{t("saveFailed")}</span>}
    </div>
  );
}
