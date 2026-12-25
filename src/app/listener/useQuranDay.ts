"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ListenerView } from "@/server/muddakir-listeners";
import type { SessionEvent } from "@/server/quran-day";
import { IdbQueueStore } from "@/app/muddakir/idb-store";
import { apiFetch } from "@/lib/api-fetch";
import { browserDeps, buildEvent, type DeviceEventInput, EventQueue, MemoryQueueStore, type QuranDayType, type QueuedEvent } from "@/lib/muddakir";

const REFRESH_MS = 30_000;
const LIVE_MS = 5_000;
const RETRY_MS = 8_000;

/**
 * اليوم القرآنيّ على جوال المسمّع: كلّ ضغطةٍ تُحفظ في الجهاز أوّلاً ثمّ تُرسل، وما لم يُرسل يُعاد إرساله حين
 * تعود الشبكة أو تُفتح الصفحة. المعروض = ما في الخادم + ما في الجهاز ولم يصل بعد.
 */
export function useQuranDay() {
  const [view, setView] = useState<ListenerView | null>(null);
  const [failed, setFailed] = useState(false);
  const [local, setLocal] = useState<QueuedEvent[]>([]);
  const [rejected, setRejected] = useState<ReadonlySet<string>>(new Set());
  const queues = useRef<EventQueue[]>([]);
  const ready = useRef<Promise<void>>(Promise.resolve());
  const busy = useRef(false), again = useRef(false);

  const load = useCallback(async () => {
    const res = await apiFetch("/api/listener").catch(() => null);
    const json = res?.ok ? ((await res.json().catch(() => null)) as ListenerView | null) : null;
    if (json) setView(json);
    else if (res?.status === 401 || res?.status === 403) setView(null); // أُوقف أو خرج: لا يبقى المعروض
    setFailed(!json);
  }, []);

  const send = useCallback(async (events: DeviceEventInput[]) => {
    const res = await apiFetch("/api/listener/events", { method: "POST", body: { events } });
    if (res.status === 403) await load();
    if (!res.ok) throw new Error(`send-${res.status}`);
    const bad = ((await res.json()) as { rejected: string[] }).rejected;
    if (bad.length) setRejected((r) => new Set([...r, ...bad]));
    const sent = new Set(events.map((e) => e.clientEventId));
    setLocal((l) => l.map((e) => (sent.has(e.clientEventId) ? { ...e, sent: true } : e)));
  }, [load]);

  const flush = useCallback(async () => {
    if (busy.current) { again.current = true; return; }
    busy.current = true;
    try {
      do { again.current = false; for (const q of queues.current) await q.flush(send); } while (again.current);
    } catch { /* بلا شبكة: يبقى في الجهاز */ }
    busy.current = false;
  }, [send]);

  useEffect(() => { void load(); }, [load]);

  // طابورٌ لكلّ مسمّع، فلا تُرسل ضغطات مسمّعٍ باسم غيره على الجوال نفسه. وبلا IndexedDB ففي الذاكرة.
  const listenerId = view?.listenerId;
  useEffect(() => {
    if (!listenerId) return;
    let live = true;
    const disk = new EventQueue(new IdbQueueStore(`quran-day-${listenerId}`, false));
    ready.current = disk.pending().then((kept) => {
      if (!live) return;
      queues.current = [disk, new EventQueue(new MemoryQueueStore())];
      setLocal((l) => [...kept, ...l]);
    }, () => { if (live) queues.current = [new EventQueue(new MemoryQueueStore())]; });
    void ready.current.then(() => { if (live) void flush(); });
    return () => { live = false; };
  }, [listenerId, flush]);

  const unsent = local.filter((e) => !e.sent && !rejected.has(e.clientEventId)).length;
  useEffect(() => {
    if (!unsent) return;
    const timer = setInterval(() => void flush(), RETRY_MS);
    return () => clearInterval(timer);
  }, [unsent, flush]);
  const live = !!view?.live;
  useEffect(() => {
    const wake = () => { if (document.visibilityState === "visible") { void flush(); void load(); } };
    const timer = setInterval(wake, live ? LIVE_MS : REFRESH_MS);
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => { clearInterval(timer); window.removeEventListener("online", wake); document.removeEventListener("visibilitychange", wake); };
  }, [flush, load, live]);

  const dayId = view?.dayId ?? null;
  const emit = useCallback((studentId: string, hizb: number, type: QuranDayType, extra: { targetId?: string; text?: string } = {}): SessionEvent => {
    const e = buildEvent(type, { dayId, studentId, hizb, ...extra }, browserDeps);
    setLocal((l) => [...l, { ...e, sent: false }]);
    void (async () => {
      await ready.current;
      const [first, memory] = queues.current;
      try { await first?.enqueue(e); } catch { await memory?.enqueue(e); }
      await flush();
    })();
    return toSession(e);
  }, [dayId, flush]);

  /** أحداث كلّ حافظٍ في اليوم المفتوح. */
  const events = useMemo(() => {
    const of = new Map<string, SessionEvent[]>();
    for (const h of view?.hafiz ?? []) {
      const known = new Set(h.events?.map((e) => e.id));
      of.set(h.id, [...(h.events ?? []), ...local.filter((e) => e.payload?.dayId === dayId && e.payload?.studentId === h.id && !known.has(e.clientEventId) && !rejected.has(e.clientEventId)).map(toSession)]);
    }
    return of;
  }, [view, local, rejected, dayId]);

  /** في التوزيع الحيّ: إنهاء المقطع بعد وصول ضغطاته كلّها، أو استراحة. يعيد مفتاح الخطأ. */
  const act = useCallback(async (action: "finish" | "break" | "back"): Promise<string | null> => {
    if (action === "finish") {
      await flush();
      if ((await Promise.all(queues.current.map((q) => q.pending()))).some((q) => q.length)) return "needNet";
    }
    const res = await apiFetch("/api/listener/turn", { method: "POST", body: { action, turnId: view?.live?.turnId } }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as (ListenerView & { key?: string }) | null | undefined;
    if (res?.ok && json) { setView(json); return null; }
    await load();
    return json?.key === "quranDayBoardOff" ? "wNotMarked" : "failed";
  }, [flush, load, view?.live?.turnId]);

  return { view, failed, load, emit, act, events, unsent, lost: rejected.size };
}

function toSession(e: DeviceEventInput): SessionEvent {
  const p = e.payload as { hizb: number; targetId?: string; text?: string };
  return { id: e.clientEventId, hizb: p.hizb, type: e.type as QuranDayType, targetId: p.targetId ?? null, text: p.text ?? null, mine: true };
}
