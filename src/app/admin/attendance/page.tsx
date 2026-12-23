"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { makkahDayDate } from "@/lib/makkah-day";
import { useMe } from "@/lib/useMe";
import { AppShell, Card, Button, Badge, Input, EmptyState, Skeleton, ui, sp } from "@/components/ui";
import { attendanceLockAr as tLock } from "@/i18n/ar/attendance-lock";
import { navAr } from "@/i18n/ar/nav";

const PROGRAM_AR: Record<string, string> = {
  QAIDAH_MADANIYYAH: navAr.civilBase,
  MARAQI: navAr.maraqi,
  MUDDAKIR: navAr.grpMuddakir,
  WEEKLY: navAr.weekly,
};

interface Circle { id: string; nameAr: string; }
interface RosterRow { studentId: string; name: string; status: string; note: string | null; programKey: string | null; }
interface QueuedSession { circleId: string; date: string; exceptions: { studentId: string; status: string }[]; }
interface CardData {
  roster: RosterRow[];
  loadState: "loading" | "ready" | "error";
  saved: boolean;
  saving: boolean;
  err: string | null;
  msg: string | null;
}

// ح/غ/ت/س = حاضر/غائب/تأخّر/خرج بدون إذن
const BTN_OPTS: { label: string; value: string; ariaLabel: string }[] = [
  { label: "ح", value: "PRESENT",           ariaLabel: "حاضر" },
  { label: "غ", value: "ABSENT_UNEXCUSED",  ariaLabel: "غائب" },
  { label: "ت", value: "LATE",              ariaLabel: "متأخر" },
  { label: "س", value: "LEFT_NO_PERMISSION", ariaLabel: "خرج بدون إذن" },
];
const BTN_COLOR: Record<string, string> = {
  PRESENT: "#16a34a",
  ABSENT_UNEXCUSED: "#dc2626",
  LATE: "#d97706",
  LEFT_NO_PERMISSION: "#6b7280",
};

const QUEUE_KEY = "albrrak.attendance.queue";

function todayISO(): string { return makkahDayDate(new Date()); }
async function tok(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}
function readQueue(): QueuedSession[] {
  try { const raw = localStorage.getItem(QUEUE_KEY); return raw ? (JSON.parse(raw) as QueuedSession[]) : []; } catch { return []; }
}
function writeQueue(q: QueuedSession[]): void { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); }

const isLockError = (key?: string) => key === "attendanceDayLocked";
const isExcused = (s: string) => s === "ABSENT_EXCUSED" || s === "PRE_EXCUSED";

export default function AttendancePage() {
  const { me } = useMe();
  const [date, setDate] = useState(todayISO());
  const [circles, setCircles] = useState<Circle[]>([]);
  const [cardData, setCardData] = useState<Record<string, CardData>>({});
  const [pageReady, setPageReady] = useState(false);
  const [pageErr, setPageErr] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [pendingMsg, setPendingMsg] = useState<string | null>(null);
  const [lockedDays, setLockedDays] = useState<{ circleId: string; date: string }[]>([]);

  const markLocked = useCallback((cid: string, d: string) => {
    setLockedDays((p) => p.some((x) => x.circleId === cid && x.date === d) ? p : [...p, { circleId: cid, date: d }]);
  }, []);
  const refreshPending = useCallback(() => setPending(readQueue().length), []);

  const updateCard = useCallback((id: string, patch: Partial<CardData>) => {
    setCardData((p) => ({ ...p, [id]: { ...p[id], ...patch } }));
  }, []);

  const flush = useCallback(async () => {
    const q = readQueue();
    if (!q.length) return;
    const t = await tok();
    if (!t) return;
    const remain: QueuedSession[] = [];
    for (const s of q) {
      try {
        const res = await fetch(`/api/circles/${s.circleId}/attendance`, {
          method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${t}` },
          body: JSON.stringify({ date: s.date, exceptions: s.exceptions }),
        });
        if (!res.ok) {
          remain.push(s);
          const j = (await res.json().catch(() => ({}))) as { error?: string; key?: string };
          if (isLockError(j.key)) markLocked(s.circleId, s.date);
        }
      } catch { remain.push(s); }
    }
    writeQueue(remain);
    refreshPending();
    if (!remain.length && q.length) setPendingMsg("تمّت مزامنة الرصد المؤجَّل.");
  }, [refreshPending, markLocked]);

  // تحميل الحلقات مرّةً واحدة
  useEffect(() => {
    void (async () => {
      const t = await tok();
      if (!t) { setPageErr("تحتاج دخولاً."); setPageReady(true); return; }
      const res = await fetch("/api/attendance/circles", { headers: { authorization: `Bearer ${t}` } });
      if (!res.ok) { setPageErr("تعذّر تحميل الحلقات."); setPageReady(true); return; }
      const j = (await res.json()) as { circles?: Circle[] };
      setCircles(j.circles ?? []);
      setPageReady(true);
      refreshPending();
      void flush();
    })();
  }, [flush, refreshPending]);

  // تحميل قوائم كل الحلقات عند تغيير التاريخ أو الحلقات
  useEffect(() => {
    if (!circles.length) return;
    setCardData(() => {
      const next: Record<string, CardData> = {};
      for (const c of circles) next[c.id] = { roster: [], loadState: "loading", saved: false, saving: false, err: null, msg: null };
      return next;
    });
    void (async () => {
      const t = await tok();
      if (!t) return;
      await Promise.all(circles.map(async (circle) => {
        try {
          const res = await fetch(`/api/circles/${circle.id}/attendance?date=${encodeURIComponent(date)}`, {
            headers: { authorization: `Bearer ${t}` },
          });
          if (res.ok) {
            const j = (await res.json()) as { roster?: RosterRow[] };
            updateCard(circle.id, { roster: j.roster ?? [], loadState: "ready" });
          } else {
            updateCard(circle.id, { loadState: "error" });
          }
        } catch { updateCard(circle.id, { loadState: "error" }); }
      }));
    })();
  }, [circles, date, updateCard]);

  // إعادة المزامنة عند عودة الاتصال
  useEffect(() => {
    const onOnline = () => void flush();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [flush]);

  function setStatus(circleId: string, studentId: string, status: string) {
    setCardData((p) => {
      const c = p[circleId];
      if (!c) return p;
      return { ...p, [circleId]: { ...c, saved: false, roster: c.roster.map((s) => s.studentId === studentId ? { ...s, status } : s) } };
    });
  }

  async function saveCard(circleId: string) {
    const c = cardData[circleId];
    if (!c) return;
    updateCard(circleId, { saving: true, err: null, msg: null });
    const exceptions = c.roster.filter((s) => s.status !== "PRESENT").map((s) => ({ studentId: s.studentId, status: s.status }));
    const t = await tok();
    if (!t) { updateCard(circleId, { saving: false, err: "تحتاج دخولاً." }); return; }
    try {
      const res = await fetch(`/api/circles/${circleId}/attendance`, {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${t}` },
        body: JSON.stringify({ date, exceptions }),
      });
      if (res.ok) {
        const j = (await res.json()) as { present: number; absent: number };
        updateCard(circleId, { saving: false, saved: true, msg: `حاضر ${j.present}، غائب/مستثنى ${j.absent}` });
      } else {
        const j = (await res.json().catch(() => ({}))) as { error?: string; key?: string };
        updateCard(circleId, { saving: false, err: j.error ?? "تعذّر الحفظ." });
        if (isLockError(j.key)) {
          const q = readQueue(); q.push({ circleId, date, exceptions }); writeQueue(q); refreshPending();
          markLocked(circleId, date);
        }
      }
    } catch {
      const q = readQueue(); q.push({ circleId, date, exceptions }); writeQueue(q); refreshPending();
      updateCard(circleId, { saving: false, msg: "لا اتصال — حُفظ محليّاً وسيُزامن عند عودة الشبكة." });
    }
  }

  async function requestUnlock(cid: string, d: string) {
    const reason = window.prompt(tLock.unlockReasonPrompt);
    if (!reason?.trim()) return;
    const t = await tok(); if (!t) return;
    const res = await fetch(`/api/circles/${cid}/attendance/unlock-request`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${t}` },
      body: JSON.stringify({ date: d, reason }),
    });
    if (res.ok) setPendingMsg(tLock.unlockRequested);
    else { const j = (await res.json().catch(() => ({}))) as { error?: string }; setPendingMsg(j.error ?? "تعذّر الطلب."); }
  }

  // ملخّص الصفحة
  const readyCircles = circles.filter((c) => cardData[c.id]?.loadState === "ready");
  const totalPresent = readyCircles.reduce((s, c) => s + (cardData[c.id]?.roster.filter((r) => r.status === "PRESENT" || isExcused(r.status)).length ?? 0), 0);
  const totalAbsent = readyCircles.reduce((s, c) => s + (cardData[c.id]?.roster.filter((r) => r.status !== "PRESENT" && !isExcused(r.status)).length ?? 0), 0);
  const submittedCount = circles.filter((c) => cardData[c.id]?.saved).length;

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name}
      activeHref="/admin/attendance" title="رصد الحضور"
      crumbs={[{ label: "الرئيسة", href: "/" }, { label: "التشغيل" }, { label: "الحضور" }]}>

      {/* شريط التحكّم: التاريخ + مزامنة المؤجَّل */}
      <div style={{ display: "flex", gap: sp(3), flexWrap: "wrap", alignItems: "center", marginBottom: sp(4) }}>
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ width: "auto" }} />
        {pending > 0 && (
          <Button variant="bronze" size="sm" type="button" onClick={() => void flush()}>
            مزامنة ({pending}) مؤجَّل
          </Button>
        )}
      </div>

      {pendingMsg && <p style={{ color: ui.color.success, fontSize: ui.text.xs, marginBottom: sp(2) }}>{pendingMsg}</p>}
      {pageErr && <p style={{ color: ui.color.danger, fontSize: ui.text.xs, marginBottom: sp(2) }}>{pageErr}</p>}

      {/* أيام مقفلة (§٨) */}
      {lockedDays.map((l) => (
        <Card key={`${l.circleId}:${l.date}`} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: sp(3), padding: `${sp(2)} ${sp(4)}`, marginBottom: sp(2), borderColor: ui.color.danger }}>
          <span style={{ display: "flex", gap: sp(2), alignItems: "center", flexWrap: "wrap" }}>
            <Badge tone="danger">{tLock.offlineLockedBadge}</Badge>
            <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>{tLock.offlineLockedHint} ({l.date})</span>
          </span>
          <Button size="sm" variant="bronze" type="button" onClick={() => void requestUnlock(l.circleId, l.date)}>{tLock.requestUnlock}</Button>
        </Card>
      ))}

      {/* ملخّص الصفحة */}
      {readyCircles.length > 0 && (
        <div style={{ display: "flex", gap: sp(3), flexWrap: "wrap", marginBottom: sp(4) }}>
          <div style={{ background: ui.color.surface, border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.lg, padding: `${sp(2)} ${sp(4)}`, display: "flex", gap: sp(2), alignItems: "baseline" }}>
            <span style={{ fontSize: 24, fontWeight: 700, color: "#16a34a" }}>{totalPresent}</span>
            <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>حاضرون</span>
          </div>
          <div style={{ background: ui.color.surface, border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.lg, padding: `${sp(2)} ${sp(4)}`, display: "flex", gap: sp(2), alignItems: "baseline" }}>
            <span style={{ fontSize: 24, fontWeight: 700, color: "#dc2626" }}>{totalAbsent}</span>
            <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>غائبون</span>
          </div>
          <div style={{ background: ui.color.surface, border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.lg, padding: `${sp(2)} ${sp(4)}`, display: "flex", gap: sp(2), alignItems: "center" }}>
            <span style={{ fontSize: ui.text.xs, color: ui.color.primary, fontWeight: 700 }}>
              مرفوعة {submittedCount}/{circles.length}
            </span>
          </div>
        </div>
      )}

      {/* لا حلقات */}
      {pageReady && !pageErr && circles.length === 0 && (
        <EmptyState title="لا حلقات تَرصدها" description="لم تُسنَد إليك حلقةٌ للرصد بعد." />
      )}

      {/* شبكة البطاقات (١–٣ أعمدة) */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: sp(4) }}>
        {circles.map((circle) => {
          const c: CardData = cardData[circle.id] ?? { roster: [], loadState: "loading", saved: false, saving: false, err: null, msg: null };
          return (
            <div key={circle.id} style={{
              background: ui.color.surface,
              border: `1.5px solid ${c.saved ? "#16a34a" : ui.color.border}`,
              borderRadius: ui.radius.lg, padding: sp(4),
              display: "flex", flexDirection: "column", gap: sp(2),
            }}>
              {/* رأس البطاقة */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <h3 style={{ margin: 0, fontSize: ui.text.base, fontWeight: 700 }}>{circle.nameAr}</h3>
                {c.saved && <Badge tone="success">مرفوع ✓</Badge>}
              </div>

              {/* تحميل */}
              {c.loadState === "loading" && (
                <div style={{ display: "flex", flexDirection: "column", gap: sp(1) }}>
                  {[0, 1, 2].map((i) => <Skeleton key={i} height={36} />)}
                </div>
              )}

              {/* خطأ */}
              {c.loadState === "error" && (
                <p style={{ color: ui.color.danger, fontSize: ui.text.xs, margin: 0 }}>تعذّر تحميل القائمة.</p>
              )}

              {/* لا طلاب */}
              {c.loadState === "ready" && c.roster.length === 0 && (
                <p style={{ color: ui.color.muted, fontSize: ui.text.xs, margin: 0 }}>لا طلاب في هذه الحلقة.</p>
              )}

              {/* صفوف الطلاب */}
              {c.loadState === "ready" && c.roster.map((s) => (
                <div key={s.studentId} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: sp(2) }}>
                  <span style={{ flex: 1, fontSize: "13px", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {s.name}
                    {s.programKey && PROGRAM_AR[s.programKey] && (
                      <span style={{ fontSize: 11, color: ui.color.muted, marginRight: sp(1) }}> · {PROGRAM_AR[s.programKey]}</span>
                    )}
                  </span>
                  {isExcused(s.status) ? (
                    <Badge tone="success">معتمَد</Badge>
                  ) : (
                    <div style={{ display: "flex", gap: 3 }}>
                      {BTN_OPTS.map((opt) => {
                        const active = s.status === opt.value;
                        const btnColor = BTN_COLOR[opt.value] ?? ui.color.muted;
                        return (
                          <button key={opt.value}
                            onClick={() => setStatus(circle.id, s.studentId, opt.value)}
                            aria-label={opt.ariaLabel}
                            aria-pressed={active}
                            style={{
                              width: 32, height: 32,
                              border: `1.5px solid ${active ? btnColor : ui.color.border}`,
                              background: active ? `${btnColor}20` : ui.color.bg,
                              color: active ? btnColor : ui.color.muted,
                              borderRadius: ui.radius.sm, cursor: "pointer",
                              fontFamily: ui.font, fontWeight: 700, fontSize: 13,
                            }}
                          >{opt.label}</button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}

              {/* تذييل البطاقة */}
              {c.loadState === "ready" && c.roster.length > 0 && (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: sp(2), borderTop: `1px solid ${ui.color.border}`, paddingTop: sp(2), marginTop: sp(1) }}>
                  <span style={{ fontSize: ui.text.xs }}>
                    {c.err && <span style={{ color: ui.color.danger }}>{c.err}</span>}
                    {!c.err && c.msg && <span style={{ color: c.saved ? "#16a34a" : ui.color.muted }}>{c.msg}</span>}
                    {!c.err && !c.msg && <span style={{ color: ui.color.muted }}>الجميع حاضرون افتراضًا</span>}
                  </span>
                  <Button type="button" size="sm" disabled={c.saving} onClick={() => void saveCard(circle.id)}>
                    {c.saving ? "…" : "ارفع حضور الحلقة"}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </AppShell>
  );
}
