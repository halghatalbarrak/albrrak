"use client";

import { useRef, useState } from "react";
import type { MarkTap } from "@/components/mushaf/Mushaf";
import { MushafButton } from "@/components/mushaf/MushafButton";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { toggleMark, type MushafMarkAt } from "@/lib/mushaf/marks";

/** مصحف اللقاء: «خطأ» يفتح موضع علاجٍ كما لو أُدخل بصفحته وسطره، و«تردد» موضعٌ يُراجَع فقط. */
export function MeetingMushaf({ page, studentId, onChanged }: { page: number; studentId: string; onChanged: () => void }) {
  const t = useT("mushaf");
  const [marks, setMarks] = useState<MushafMarkAt[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const queue = useRef(Promise.resolve());
  const changed = useRef(false);
  const tap = ({ pos, line, kind, now }: MarkTap) => {
    const before = marks;
    setNote(null);
    setMarks(toggleMark(marks, pos, kind).marks);
    changed.current = true;
    queue.current = queue.current.then(async () => {
      const res = await apiFetch("/api/mushaf/marks", { method: "POST", body: { action: "meeting", studentId, ...pos, line, kind: now } }).catch(() => null);
      if (res?.ok) return;
      setMarks(before);
      setNote(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? t("saveFailed"));
    });
  };
  return (
    <MushafButton page={page} studentId={studentId} day={makkahDayDate(new Date())} onToday={(all) => setMarks(all.filter((m) => m.source === "MUDDAKIR"))}
      marking={{ marks, onTap: tap, note }} onClosed={() => { if (changed.current) void queue.current.then(onChanged); changed.current = false; }} />
  );
}
