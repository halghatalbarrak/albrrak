"use client";

import { useRef, useState } from "react";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { inRange, toggleMark, type AyahRange, type MushafMarkAt } from "@/lib/mushaf/marks";
import type { MarkTap } from "./Mushaf";
import { MushafButton } from "./MushafButton";

export interface UnitCount { count: number | null; reverted?: boolean; undidRevert?: boolean }

/** مصحف التسميع اليوميّ: كلّ علامةٍ تُحفظ فوراً، وعدد أخطاء وحدتها يعود محسوباً من الخادم. */
export function ReciteMushaf({ studentId, date, source, units, onCount, className }: {
  studentId: string; date: string; source: "HIFZ" | "TARSEEKH" | "MURAJAAH";
  units: (AyahRange & { sessionId?: string | null })[];
  onCount?: (unit: number, saved: UnitCount) => void;
  className?: string;
}) {
  const t = useT("mushaf");
  const [marks, setMarks] = useState<MushafMarkAt[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const queue = useRef(Promise.resolve()); // بالترتيب، فلا تسبق إزالةٌ إضافتها

  const tap = ({ pos, kind, now }: MarkTap) => {
    const unit = units.findIndex((u) => inRange(pos, u));
    if (unit < 0) { setNote(t("outside")); return; }
    setNote(null);
    const before = marks;
    setMarks(toggleMark(marks, pos, kind).marks);
    queue.current = queue.current.then(async () => {
      const res = await apiFetch("/api/mushaf/marks", { method: "POST", body: { action: "recite", studentId, date, source, sessionId: units[unit]!.sessionId ?? null, ...pos, kind: now } }).catch(() => null);
      if (res?.ok) { onCount?.(unit, (await res.json()) as UnitCount); return; }
      setMarks(before);
      setNote(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? t("saveFailed"));
    });
  };
  return <MushafButton ranges={units} studentId={studentId} day={date} className={className} onToday={(all) => setMarks(all.filter((m) => m.source === source))} marking={{ marks, onTap: tap, note }} />;
}
