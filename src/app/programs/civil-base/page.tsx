"use client";

import { useDataText } from "@/i18n/useDataText";
import { fill } from "@/lib/ui-format";
import { useCallback, useEffect, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { useLocale, useT } from "@/i18n/useT";
import { useMe } from "@/lib/useMe";
import { AppShell, EmptyState, ui, sp } from "@/components/ui";

// السلّم البياني للقاعدة المدنية (§٧٫٣): الوحدات الـ١٤ (تمهيد + ١٣ باباً) كدرجٍ صاعد.
// كل باب: اسمه ووزنه ومحطته، وهدفه عند الفتح، وطريقة المؤلف للمعلم. حالات صريحة.

interface Step {
  stageId: string;
  ordinal: number;
  nameAr: string;
  weight: number;
  cumulativeWeight: number;
  milestone: number | null;
  objective: string | null;
  teacherNotes: string | null;
  state: string | null;
}
interface Ladder {
  programId: string;
  totalWeight: number;
  steps: Step[];
  progress: { completedWeight: number; totalWeight: number; percent: number } | null;
}
interface View {
  ladder: Ladder | null;
  canSeeTeacherNotes: boolean;
}
interface QaidahPosition {
  seeded: boolean; started: boolean; graduated: boolean;
  totalLessons: number; completedLessons: number; percent: number;
  current: { lessonName: string; chapterName: string | null; lessonIndexInChapter: number; lessonsInChapter: number } | null;
  deferredIsLatest: boolean;
}

const STATE_KEY: Record<string, string> = {
  NOT_STARTED: "notStarted",
  IN_PROGRESS: "inProgress",
  AWAITING_HASAD: "awaitingHarvest",
  REPAIRING: "repair",
  COMPLETED: "complete",
};

const centered: React.CSSProperties = {
  minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
  gap: sp(3), background: ui.color.bg, fontFamily: ui.font, color: ui.color.text,
};

const CRUMB_KEYS = [{ label: "home", href: "/" }, { label: "programs" }, { label: "primer" }];

export default function CivilBaseLadderPage() {
  const td = useDataText();
  const locale = useLocale();
  const tp = useT("pages");
  const tpr = useT("programsPage");
  const { me } = useMe();
  const [view, setView] = useState<View | null>(null);
  const [position, setPosition] = useState<QaidahPosition | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error" | "unauth">("loading");
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const {
        data: { session },
      } = await supabaseBrowser().auth.getSession();
      if (!session) {
        setStatus("unauth");
        return;
      }
      const res = await fetch("/api/programs/civil-base/ladder", {
        headers: { authorization: `Bearer ${session.access_token}` },
      });
      if (res.status === 401 || res.status === 403) {
        setStatus("unauth");
        return;
      }
      if (!res.ok) {
        setStatus("error");
        return;
      }
      setView((await res.json()) as View);
      setStatus("ready");
      // موضع الطالب في الدروس (إضافةٌ لا تُعطّل السلّم إن غابت) — الجلسة اليوميّة (QAIDAH_RULES).
      try {
        const pr = await fetch("/api/me/qaidah", { headers: { authorization: `Bearer ${session.access_token}` } });
        if (pr.ok) setPosition(((await pr.json()) as { position: QaidahPosition | null }).position);
      } catch { /* الموضع إضافةٌ اختياريّة */ }
    } catch {
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (status === "loading") return <main style={centered}>{tpr("loading")}</main>;
  if (status === "unauth")
    return (
      <main style={centered}>
        <p>{tpr("needLoginLadder")}</p>
        <a href="/login" style={{ color: ui.color.primary, fontWeight: 600 }}>{tpr("login")}</a>
      </main>
    );
  if (status === "error")
    return (
      <main style={centered}>
        <p style={{ color: ui.color.danger }}>{tpr("loadLadderFailed")}</p>
        <button type="button" onClick={() => void load()}>{tpr("retryFull")}</button>
      </main>
    );

  const steps = view?.ladder?.steps ?? [];
  if (!view?.ladder || steps.length === 0)
    return (
      <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/programs/civil-base"
        title={tp("primerLadder")} crumbs={CRUMB_KEYS.map((x) => ({ ...x, label: tp(x.label) }))}>
        <EmptyState title={tp("noChapters")} />
      </AppShell>
    );

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/programs/civil-base"
      title={tp("primerLadder")} crumbs={CRUMB_KEYS.map((x) => ({ ...x, label: tp(x.label) }))}>
      {(me?.roles ?? []).some((r) => ["CIRCLE_MANAGER", "SUPER_ADMIN", "TECH_ADMIN"].includes(r)) && (
        <div style={{ marginBottom: sp(3) }}>
          <a href="/admin/programs/QAIDAH_MADANIYYAH/settings" style={{ fontSize: ui.text.xs, fontWeight: 600, color: ui.color.primary, textDecoration: "none", border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.md, padding: `${sp(1.5)} ${sp(2.5)}` }}>{tpr("transitionSettingsToMaraqi")}</a>
        </div>
      )}
      {position?.seeded && (
        <div style={{ padding: `${sp(3)} ${sp(4)}`, marginBottom: sp(4), background: ui.color.surface, border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.md, borderInlineStart: `4px solid ${ui.color.primary}` }}>
          {position.graduated ? (
            <strong style={{ color: ui.color.success }}>{tpr("qaidahCompleted")}</strong>
          ) : position.current ? (
            <>
              <strong>{tpr("yourPositionNow")}</strong>{" "}
              {position.current.chapterName ? <>{tp("chapterOpen")}{td(position.current.chapterName)}{tp("quoteClose")} — </> : null}
              {tp("lessonOpen")}{td(position.current.lessonName)}{tp("lessonClose")}{" "}{position.current.lessonIndexInChapter}{" "}{tp("of")}{" "}{position.current.lessonsInChapter})
              {" · "}{tp("youFinished")}{" "}{position.completedLessons}{" "}{tp("of")}{" "}{position.totalLessons} ({position.percent}%)
              {position.deferredIsLatest ? <> · <strong style={{ color: ui.color.bronze }}>{tpr("lastSessionDeferred")}</strong></> : null}
            </>
          ) : (
            <span style={{ color: ui.color.muted }}>{tpr("lessonsNotStarted")}</span>
          )}
        </div>
      )}
      {view.ladder.progress && (
        <p style={{ color: ui.color.muted }}>
          {tp("weightedProgress")}{" "}{view.ladder.progress.percent}% (
          {view.ladder.progress.completedWeight}/{view.ladder.progress.totalWeight})
        </p>
      )}
      {/* درجٌ صاعد: نعرض من الأعلى (الأخير) إلى الأسفل (التمهيد) ليبدو سلّمًا. */}
      <ol style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {[...steps].reverse().map((s) => {
          const isOpen = open[s.stageId];
          // نصّ الكتاب عربيٌّ كما ورد، بلا ترجمةٍ معتمدة: يظهر للقارئ بالعربية وحدها.
          const notes = locale === "ar" ? s.teacherNotes : null;
          const height = 44 + s.cumulativeWeight * 3; // ارتفاع الدرجة يتبع الوزن التراكمي
          return (
            <li key={s.stageId} style={{ marginBottom: 6 }}>
              <button
                type="button"
                onClick={() => setOpen((o) => ({ ...o, [s.stageId]: !o[s.stageId] }))}
                style={{
                  width: `${Math.min(100, 30 + (s.cumulativeWeight / view.ladder!.totalWeight) * 70)}%`,
                  minHeight: 44,
                  textAlign: "start",
                  padding: `${sp(2)} ${sp(3)}`,
                  border: `1px solid ${ui.color.primary}`,
                  borderRadius: ui.radius.md,
                  fontFamily: ui.font,
                  color: ui.color.text,
                  background: s.state === "COMPLETED" ? "var(--color-ok-bg)" : ui.color.surface,
                  cursor: "pointer",
                }}
                title={fill(tp("approxHeight"), { p0: height })}
              >
                <strong>{s.ordinal === 0 ? tp("introduction") : fill(tp("chapterN"), { p0: s.ordinal })}:</strong> {td(s.nameAr)}
                {"  "}
                <span style={{ color: ui.color.muted, fontSize: ui.text.xs }}>
                  {tp("weight")}{" "}{s.weight}
                  {s.milestone ? fill(tp("stationN"), { p0: s.milestone }) : tp("outsideStations")}
                  {s.state ? ` · ${tp(STATE_KEY[s.state] ?? s.state)}` : ""}
                </span>
              </button>
              {isOpen && (
                <div style={{ padding: `${sp(2)} ${sp(3)}`, fontSize: ui.text.xs }}>
                  {s.objective && (
                    <p style={{ margin: "0 0 6px" }}>
                      <strong>{tpr("goal")}</strong> {td(s.objective)}
                    </p>
                  )}
                  {notes && (
                    <details>
                      <summary style={{ cursor: "pointer", color: ui.color.primary }}>
                        {tpr("teacherMethod")}
                      </summary>
                      <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", color: ui.color.muted }}>
                        {notes}
                      </pre>
                    </details>
                  )}
                  {!s.objective && !notes && (
                    <p style={{ color: ui.color.muted, margin: 0 }}>{tpr("noChapterDetails")}</p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </AppShell>
  );
}
