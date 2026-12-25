"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api-fetch";
import { readMarks, readSessions, withMark, withoutMark, writeMarks, writeSessions, type QueuedMark, type QueuedSession } from "@/lib/attendance-queue";

export interface LockedDay { circleId: string; date: string }
interface Pending { count: number; locked: LockedDay[] }
/** نتيجة إرسال رصدٍ واحد: وصل، أو رُفض لقفل اليوم، أو لن يُقبل أبداً، أو يبقى. */
type Sent = "ok" | "locked" | "never" | "keep";

const NONE: Pending = { count: 0, locked: [] };

function snapshot(): Pending {
  const all = [...readMarks(), ...readSessions()];
  const days = new Map(all.filter((x) => x.locked).map((x) => [`${x.circleId}|${x.date}`, { circleId: x.circleId, date: x.date }]));
  return { count: all.length, locked: [...days.values()] };
}

async function send(url: string, body: unknown): Promise<Sent> {
  const res = await apiFetch(url, { method: "POST", body }).catch(() => null);
  if (res?.ok) return "ok";
  const key = ((await res?.json().catch(() => null)) as { key?: string } | null | undefined)?.key;
  return key === "attendanceDayLocked" ? "locked" : key === "notClassDay" ? "never" : "keep";
}

/** ما حُفظ قديماً بلا الحاضرين: من ليس في استثناءاته كان «حاضراً» على الشاشة. null إن تعذّرت القائمة. */
async function marksOf(s: QueuedSession) {
  if (s.marks) return s.marks;
  const res = await apiFetch(`/api/circles/${s.circleId}/attendance?date=${encodeURIComponent(s.date)}`).catch(() => null);
  if (!res?.ok) return null;
  const { roster = [] } = (await res.json()) as { roster?: { studentId: string }[] };
  const old = new Map((s.exceptions ?? []).map((m) => [m.studentId, m.status]));
  return roster.map((r) => ({ studentId: r.studentId, status: old.get(r.studentId) ?? "PRESENT" }));
}

/** طابور الرصد في الجهاز: يُرسَل عند فتح الشاشة وعند عودة الشبكة. onSent بعد وصول شيءٍ منه. */
export function useAttendanceQueue(onSent: () => void) {
  const [pending, setPending] = useState<Pending>(NONE);
  const busy = useRef(false);
  const sent = useRef(onSent);
  useEffect(() => { sent.current = onSent; }, [onSent]);
  const refresh = useCallback(() => setPending(snapshot()), []);

  const flush = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    let arrived = false;
    try {
      // حلقةٌ حُفظت ليومها أكثر من مرّة: الأخيرة وحدها.
      const sessions = new Map(readSessions().map((s) => [`${s.circleId}|${s.date}`, s]));
      for (const s of sessions.values()) {
        const marks = await marksOf(s);
        const r = marks ? await send(`/api/circles/${s.circleId}/attendance`, { date: s.date, exceptions: marks }) : "keep";
        if (r === "keep") continue;
        arrived ||= r === "ok";
        const is = (x: QueuedSession) => x.circleId === s.circleId && x.date === s.date;
        writeSessions(r === "locked" ? readSessions().map((x) => (is(x) ? { ...x, locked: true } : x)) : readSessions().filter((x) => !is(x)));
      }
      for (const m of readMarks()) {
        const r = await send(`/api/circles/${m.circleId}/mark-attendance`, { studentId: m.studentId, status: m.status, date: m.date });
        if (r === "keep") continue;
        arrived ||= r === "ok";
        // أشّر المعلّم غيرها أثناء الإرسال؟ تبقى الجديدة.
        if (!readMarks().some((x) => x.studentId === m.studentId && x.date === m.date && x.status === m.status)) continue;
        writeMarks(r === "locked" ? withMark(readMarks(), { ...m, locked: true }) : withoutMark(readMarks(), m));
      }
    } finally {
      busy.current = false;
      refresh();
    }
    if (arrived) sent.current();
  }, [refresh]);

  useEffect(() => {
    const online = () => void flush();
    refresh();
    if (snapshot().count) online();
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [flush, refresh]);

  /** يحفظ في الجهاز؛ false إن منع التخزين. */
  const keep = useCallback((marks: QueuedMark[]): boolean => {
    const ok = writeMarks(marks.reduce<QueuedMark[]>((q, m) => withMark(q, m), readMarks()));
    refresh();
    return ok;
  }, [refresh]);
  /** وصل الخادمَ رصدٌ أحدث لهؤلاء. */
  const forget = useCallback((studentIds: readonly string[], date: string) => {
    const q = readMarks();
    const next = q.filter((x) => !(x.date === date && studentIds.includes(x.studentId)));
    if (next.length !== q.length) { writeMarks(next); refresh(); }
  }, [refresh]);

  return { pending, flush, keep, forget };
}
