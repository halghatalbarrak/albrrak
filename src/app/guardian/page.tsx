"use client";

import { useDataText } from "@/i18n/useDataText";
import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { FamilyBoard } from "@/components/FamilyBoard";
import { AppShell, Card, Badge, SectionTitle, Skeleton, ui, sp } from "@/components/ui";
import { arNum } from "@/lib/format";
import { useFormat } from "@/i18n/useFormat";
import { percent } from "@/lib/ui-format";
import { useT } from "@/i18n/useT";
import { PointsLink } from "@/components/points/PointsLink";
import { MistakeSpots } from "@/components/mushaf/MistakeSpots";
import { KidButtons, KidDevices } from "@/components/kid/KidControls";
import { useMe } from "@/lib/useMe";
import { CodeSection } from "@/app/me/CodeSection";
import { makkahDayDate } from "@/lib/makkah-day";
import type { ChildAttendance, ChildData, ChildSession, GuardianChildrenResponse } from "@/server/guardian-page";
import type { ChildSummary } from "@/server/guardian-summary";
import { KhatmCard } from "@/components/Khatm";
import { StudentRecord } from "@/components/StudentRecord";
import { isClassDay } from "@/lib/circle-days";
import { LeaveSection } from "@/components/LeaveSection";

// ── أنواع داخليّة ───────────────────────────────────────────────

interface GuardianNote {
  id: string;
  category: "BEHAVIOR" | "HIFZ" | "ABSENCE" | "EXCELLENCE" | "OTHER";
  guardianBody: string | null;
  createdAt: string;
}

// ── مساعدات حضور ────────────────────────────────────────────────

// كلّ حالةٍ في القاعدة لها اسمٌ ولون: حالةٌ جديدة بلا اسمٍ لا تُبنى.
type Status = NonNullable<ChildAttendance["status"]>;
const ATTENDANCE: Record<Status, { label: string; tone: "success" | "bronze" | "danger" }> = {
  PRESENT: { label: "present", tone: "success" },
  LATE: { label: "late", tone: "bronze" },
  LEFT_EARLY: { label: "leftEarly", tone: "bronze" },
  PRE_EXCUSED: { label: "preExcused", tone: "bronze" },
  ABSENT_EXCUSED: { label: "absentExcused", tone: "bronze" },
  ABSENT_UNEXCUSED: { label: "absent", tone: "danger" },
  LEFT_NO_PERMISSION: { label: "leftNoPermission", tone: "danger" },
};

// ── مكوّنات ──────────────────────────────────────────────────────

function SessionLine({ session }: { session: ChildSession | null }) {
  const { surahName } = useFormat();
  const tG = useT("guardian");
  if (!session) return <span style={{ color: ui.color.muted }}>{tG("noSession")}</span>;
  const parts: string[] = [];
  if (session.hifzFromSurah != null && session.hifzToSurah != null) {
    const fromName = surahName(session.hifzFromSurah) || String(session.hifzFromSurah);
    const toName = surahName(session.hifzToSurah) || String(session.hifzToSurah);
    parts.push(
      `${tG("from")} ${fromName}:${arNum(session.hifzFromAyah ?? 1)} ${tG("to")} ${toName}:${arNum(session.hifzToAyah ?? 1)}`,
    );
  }
  if (session.tarseekhDone) parts.push(tG("tarseekhDone"));
  if (session.murajaahDone) parts.push(tG("murajaahDone"));
  if (parts.length === 0) return <span style={{ color: ui.color.muted }}>{tG("noSession")}</span>;
  return <span>{parts.join(" · ")}</span>;
}

const NOTE_CAT_LABEL: Record<GuardianNote["category"], string> = {
  BEHAVIOR: "notesCategoryBehavior",
  HIFZ: "notesCategoryHifz",
  ABSENCE: "notesCategoryAbsence",
  EXCELLENCE: "notesCategoryExcellence",
  OTHER: "notesCategoryOther",
};

function GuardianNotesSection({ studentId }: { studentId: string }) {
  const tG = useT("guardian");
  const [notes, setNotes] = useState<GuardianNote[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void (async () => {
      const { data: { session } } = await supabaseBrowser().auth.getSession();
      if (!session) return;
      const r = await fetch(`/api/students/${studentId}/notes`, {
        headers: { authorization: `Bearer ${session.access_token}` },
      });
      if (r.ok) {
        const j = (await r.json()) as { notes: GuardianNote[] };
        setNotes(j.notes);
      }
      setLoaded(true);
    })();
  }, [studentId]);

  if (!loaded || notes.length === 0) return null;

  const isNewNote = (createdAt: string) => Date.now() - new Date(createdAt).getTime() < 86_400_000;

  return (
    <div style={{ marginTop: sp(3) }}>
      <div style={{ fontWeight: 600, fontSize: ui.text.xs, marginBottom: sp(2) }}>
        {tG("notesSectionTitle")}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: sp(2) }}>
        {notes.map((n) => (
          <div
            key={n.id}
            data-testid={`guardian-note-${n.id}`}
            style={{ padding: `${sp(2)} ${sp(3)}`, background: ui.color.surface, borderRadius: 8, border: `1px solid ${ui.color.border}`, fontSize: ui.text.xs }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: sp(1) }}>
              <span style={{ color: ui.color.muted }}>{tG(NOTE_CAT_LABEL[n.category])}</span>
              {isNewNote(n.createdAt) && (
                <Badge tone="success">{tG("notesNew")}</Badge>
              )}
            </div>
            <span>{n.guardianBody ?? ""}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ChildCard({ child }: { child: ChildData }) {
  const td = useDataText();
  const tG = useT("guardian"), tm = useT("maraqi");
  const status = child.attendance.status;
  return (
    <Card style={{ marginBottom: sp(4) }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: sp(2),
        }}
      >
        <div>
          <span style={{ fontWeight: 700, fontSize: ui.text.base }}>{child.name}</span>
          {child.programName && (
            <span style={{ marginInlineStart: sp(2), color: ui.color.muted, fontSize: ui.text.xs }}>
              {td(child.programName)}
            </span>
          )}
        </div>
        <Badge tone={status ? ATTENDANCE[status].tone : "neutral"} data-testid={`attendance-${child.studentId}`}>
          {status ? tG(ATTENDANCE[status].label) : tG(child.attendance.noClass ? "noClass" : "notRecorded")}
        </Badge>
      </div>
      {child.hold && <p data-testid="hasad-hold" style={{ margin: `0 0 ${sp(3)}px`, padding: "8px 12px", borderRadius: 10, background: "var(--color-warn-bg)", fontSize: ui.text.base }}><b>{tm("memorize")}:</b> {tm(child.hold.awaitingApproval ? "heldAwaiting" : "heldForHasad")}</p>}
      {child.khatmEstimate && <KhatmCard khatm={child.khatmEstimate} />}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "auto 1fr",
          gap: `${sp(1)} ${sp(3)}`,
          fontSize: ui.text.xs,
        }}
      >
        <span style={{ color: ui.color.muted, fontWeight: 600 }}>{tG("recited")}</span>
        <SessionLine session={child.session} />
        <span style={{ color: ui.color.muted, fontWeight: 600 }}>{tG("balance")}</span>
        <span>
          {arNum(child.points)} {tG("pointsUnit")}
        </span>
        <span style={{ color: ui.color.muted, fontWeight: 600 }}>{tG("todayPoints")}</span>
        <span data-testid={`today-pts-${child.studentId}`}>
          {arNum(child.todayPoints)} {tG("pointsUnit")}
        </span>
        <span style={{ color: ui.color.muted, fontWeight: 600 }}>{tG("weekPoints")}</span>
        <span data-testid={`week-pts-${child.studentId}`}>
          {arNum(child.weekPoints)} {tG("pointsUnit")}
        </span>
        <span style={{ color: ui.color.muted, fontWeight: 600 }}>{tG("nextStation")}</span>
        <span>{child.nextStationLabel ? td(child.nextStationLabel) : tG("noNextStation")}</span>
      </div>
      {!child.hafiz && <div style={{ marginTop: sp(3) }}><PointsLink child={child.studentId} /></div>}
      <KidButtons studentId={child.studentId} name={child.name} />
      <GuardianNotesSection studentId={child.studentId} />
      <MistakeSpots studentId={child.studentId} fold />
    </Card>
  );
}

/** لوحة ملخّص الابن (تبويب محدَّد): سجلّه اليوميّ، ومتوسّط حلقته. */
function ChildSummaryPanel({ summary }: { summary: ChildSummary }) {
  const tG = useT("guardian");
  return (
    <Card style={{ marginBottom: sp(4) }}>
      <StudentRecord key={summary.studentId} src={`/api/guardian/children/${summary.studentId}/record`} />
      {summary.circleAvgRate !== null && (
        <div data-testid="circle-avg" style={{ marginTop: sp(3), display: "flex", justifyContent: "space-between", alignItems: "center", gap: sp(2) }}>
          <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>{tG("circleAvgLabel")}</span>
          <span style={{ fontWeight: 700, fontSize: ui.text.base }}>{percent(Math.round(summary.circleAvgRate * 100), "ar")}</span>
        </div>
      )}
    </Card>
  );
}

function prevDay(date: string): string {
  const d = new Date(`${date}T12:00:00+03:00`);
  d.setDate(d.getDate() - 1);
  return makkahDayDate(d);
}

function nextDay(date: string): string {
  const d = new Date(`${date}T12:00:00+03:00`);
  d.setDate(d.getDate() + 1);
  return makkahDayDate(d);
}

/** اليوم التالي في الاتجاه نفسه بلا جمعةٍ ولا سبت. */
function classDay(date: string, step: (d: string) => string, today: string): string {
  let d = step(date);
  while (d !== today && !isClassDay(d)) d = step(d);
  return d;
}

// ── الصفحة الرئيسيّة ─────────────────────────────────────────────

export default function GuardianPage() {
  const tp = useT("pages");
  const tG = useT("guardian");
  const { me } = useMe();
  const todayStr = makkahDayDate(new Date());
  const [date, setDate] = useState<string>(todayStr);
  const [children, setChildren] = useState<ChildData[] | null>(null);
  const [pendingEventsCount, setPendingEventsCount] = useState(0);
  const [pendingMarketCount, setPendingMarketCount] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  const [activeChildId, setActiveChildId] = useState<string | null>(null);
  const [summaries, setSummaries] = useState<Record<string, ChildSummary>>({});
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryErr, setSummaryErr] = useState<string | null>(null);

  const getAuth = useCallback(async () => {
    const {
      data: { session },
    } = await supabaseBrowser().auth.getSession();
    if (!session) {
      window.location.href = "/login";
      return null;
    }
    return { authorization: `Bearer ${session.access_token}` };
  }, []);

  const load = useCallback(
    async (d: string) => {
      setChildren(null);
      setErr(null);
      const auth = await getAuth();
      if (!auth) return;
      try {
        const qs = d !== todayStr ? `?date=${d}` : "";
        const res = await fetch(`/api/guardian/children${qs}`, { headers: auth });
        if (!res.ok) { setErr(tG("errLoad")); return; }
        const body = (await res.json()) as GuardianChildrenResponse;
        const list = body.children;
        setPendingEventsCount(body.pendingEventsCount ?? 0);
        setPendingMarketCount(body.pendingMarketCount ?? 0);
        setChildren(list);
        if (list.length > 0 && !activeChildId) setActiveChildId(list[0].studentId);
      } catch {
        setErr(tG("errLoad"));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [todayStr, getAuth],
  );

  const loadSummary = useCallback(
    async (studentId: string) => {
      if (summaries[studentId]) return;
      setSummaryLoading(true);
      setSummaryErr(null);
      const auth = await getAuth();
      if (!auth) return;
      try {
        const res = await fetch(`/api/guardian/children/${studentId}`, { headers: auth });
        if (!res.ok) { setSummaryErr(tG("errLoadSummary")); return; }
        const data = (await res.json()) as ChildSummary;
        setSummaries((prev) => ({ ...prev, [studentId]: data }));
      } catch {
        setSummaryErr(tG("errLoadSummary"));
      } finally {
        setSummaryLoading(false);
      }
    },
    [summaries, getAuth, tG],
  );

  useEffect(() => { void load(date); }, [date, load]);

  useEffect(() => {
    if (activeChildId) void loadSummary(activeChildId);
  }, [activeChildId, loadSummary]);

  const isToday = date === todayStr;

  const centered: React.CSSProperties = {
    minHeight: "100dvh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: ui.color.bg,
    fontFamily: ui.font,
    color: ui.color.text,
  };

  if (err) return <main style={centered}>{err}</main>;
  if (!me) return <main style={centered}><Skeleton /></main>;

  const selectedChild = children?.find((c) => c.studentId === activeChildId) ?? null;

  return (
    <AppShell
      roles={me.roles}
      userName={me.name ?? ""}
      activeHref="/guardian"
      title={tG("title")}
      crumbs={[{ label: tp("home"), href: "/" }, { label: tG("title") }]}
    >
      {/* شريط الإشعارات المعلّقة */}
      {(pendingEventsCount > 0 || pendingMarketCount > 0) && (
        <div
          data-testid="pending-banner"
          style={{
            display: "flex",
            gap: sp(3),
            flexWrap: "wrap",
            marginBottom: sp(3),
            padding: `${sp(2)} ${sp(3)}`,
            background: ui.color.surface,
            borderRadius: ui.radius.md,
            border: `1px solid ${ui.color.border}`,
          }}
        >
          {pendingEventsCount > 0 && (
            <span style={{ fontSize: ui.text.xs }}>
              <Badge tone="bronze">{arNum(pendingEventsCount)}</Badge>
              {" "}{tG("pendingEvents")}
            </span>
          )}
          {pendingMarketCount > 0 && (
            <span style={{ fontSize: ui.text.xs }}>
              <Badge tone="neutral">{arNum(pendingMarketCount)}</Badge>
              {" "}{tG("pendingMarket")}
            </span>
          )}
        </div>
      )}

      {children === null ? (
        <Skeleton />
      ) : children.length === 0 ? (
        <Card>
          <p style={{ color: ui.color.muted, textAlign: "center", margin: 0 }}>
            {tG("noChildren")}
          </p>
        </Card>
      ) : (
        <>
          <FamilyBoard />
          {/* رموز الأبناء لأمين البيدر: من دون ١٣ لا حساب له، فيُظهرها وليّه */}
          <CodeSection hasOwnStudent={false} />
          <SectionTitle>{tG("familyDetails")}</SectionTitle>
          {/* تبويبات الأبناء */}
          {children.length > 1 && (
            <div
              data-testid="child-tabs"
              style={{
                display: "flex",
                gap: sp(2),
                marginBottom: sp(4),
                borderBottom: `1px solid ${ui.color.border}`,
                paddingBottom: sp(2),
              }}
            >
              {children.map((child) => (
                <button
                  key={child.studentId}
                  data-testid={`tab-${child.studentId}`}
                  onClick={() => setActiveChildId(child.studentId)}
                  style={{
                    background: "none",
                    border: "none",
                    padding: `${sp(1)} ${sp(3)}`,
                    cursor: "pointer",
                    fontFamily: ui.font,
                    fontSize: ui.text.xs,
                    fontWeight: activeChildId === child.studentId ? 700 : 400,
                    color:
                      activeChildId === child.studentId ? ui.color.text : ui.color.muted,
                    borderBottom:
                      activeChildId === child.studentId
                        ? `2px solid ${ui.color.text}`
                        : "2px solid transparent",
                  }}
                >
                  {child.name}
                </button>
              ))}
            </div>
          )}

          {/* لوحة ملخّص الابن المحدَّد */}
          {summaryLoading && <Skeleton />}
          {summaryErr && (
            <p style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{summaryErr}</p>
          )}
          {activeChildId && summaries[activeChildId] && !summaryLoading && (
            <ChildSummaryPanel summary={summaries[activeChildId]} />
          )}

          {activeChildId && !children.find((x) => x.studentId === activeChildId)?.hafiz && <LeaveSection key={activeChildId} studentId={activeChildId} />}

          {/* شريط التنقل بين الأيام */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: sp(3),
              marginBottom: sp(4),
            }}
          >
            <button
              onClick={() => setDate(classDay(date, prevDay, todayStr))}
              style={{
                background: "none",
                border: `1px solid ${ui.color.border}`,
                borderRadius: 6,
                padding: `${sp(1)} ${sp(3)}`,
                cursor: "pointer",
                color: ui.color.text,
              }}
            >
              {tG("prevDay")}
            </button>
            <span style={{ fontWeight: 600, fontSize: ui.text.xs }}>
              {isToday ? tG("today") : date}
            </span>
            <button
              onClick={() => setDate(classDay(date, nextDay, todayStr))}
              disabled={isToday}
              style={{
                background: "none",
                border: `1px solid ${ui.color.border}`,
                borderRadius: 6,
                padding: `${sp(1)} ${sp(3)}`,
                cursor: isToday ? "default" : "pointer",
                color: isToday ? ui.color.muted : ui.color.text,
                opacity: isToday ? 0.5 : 1,
              }}
            >
              {tG("nextDay")}
            </button>
          </div>

          {/* بطاقة الابن المحدَّد (أو الكلّ إن ابنٌ واحد) */}
          {selectedChild ? (
            <ChildCard child={selectedChild} />
          ) : (
            children.map((child) => <ChildCard key={child.studentId} child={child} />)
          )}
          <KidDevices names={Object.fromEntries(children.map((x) => [x.studentId, x.name]))} />
        </>
      )}
    </AppShell>
  );
}
