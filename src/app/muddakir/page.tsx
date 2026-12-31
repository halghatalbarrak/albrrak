"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { arNum } from "@/lib/format";
import { useFormat } from "@/i18n/useFormat";
import { ui, sp, Button, Modal, Input, Select, AppShell } from "@/components/ui";
import { useT } from "@/i18n/useT";
import { useMuddakirText } from "@/i18n/useMuddakirText";
import { useMe } from "@/lib/useMe";
import {
  EventQueue,
  buildEvent,
  browserDeps,
  toFoldEvent,
  foldDay,
  makkahDayDate,
  type DeviceEventInput,
  type QueuedEvent,
} from "@/lib/muddakir";
import { IdbQueueStore } from "./idb-store";
import { TilawaCounter } from "./TilawaCounter";
import { TilawaLocator } from "./TilawaLocator";
import { CountScreen } from "./CountScreen";
import { Hero, LinkingAyah, OnlineState, Steps, type StepItem } from "./parts";
import { WardHome, type WardView } from "./WardHome";
import { BaydarLink } from "@/components/baydar/BaydarLink";
import { PointsLink } from "@/components/points/PointsLink";
import { SimpleScreenLink } from "@/components/kid/SimpleScreenLink";
import { KhatmCard } from "@/components/Khatm";
import { MushafButton } from "@/components/mushaf/MushafButton";
import { MistakeSpots } from "@/components/mushaf/MistakeSpots";
import { QuranDayMine } from "@/components/QuranDayMine";
import { DeputyNotices } from "@/components/DeputyNotices";
import { MyPledges } from "@/components/Pledge";
import { TrialHome } from "@/components/Trial";
import { QuranDayTurn } from "@/components/QuranDayTurn";
import css from "./hafiz.module.css";
import type { TilawaLineMap } from "@/lib/muddakir/tilawa-line-lookup";

// ───────────────── أنواع العرض (مرآة HafizTodayView في الخادم) ─────────────────
interface Stage { number: number; startJuz: number; endJuz: number; faceInStage: number; stageTotal: number; currentPage: number }
interface AyahPos { surah: number; ayah: number }
interface Plan {
  dayDate: string; reviewOnly: boolean; excused: boolean;
  yesterday: number[]; newFaces: number[]; ribat: number[]; reviewSlice: number[];
  newRange: { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number } | null;
  linkingAyah: AyahPos | null;
  yesterdayLinkingAyah: AyahPos | null;
  openTreatments: { page: number; lineNo: number; source: string }[];
  makeup: { forDate: string; newFromPage: number | null; newToPage: number | null } | null;
}
interface TrackChange { tracks: number[]; pendingTrack: number | null; effectiveFrom: string | null; requestedTrack: number | null }
interface TodayView {
  phase?: "MEMORIZE" | "TATHBIT" | "PERMANENT";
  ward?: WardView | null;
  dayDate: string; track: number; reviewOnly: boolean; status: string;
  positionSetAt?: string | null; // ضبطُ المدير للموضع: عدّ الجديد قبله لا يُحسب
  stage: Stage | null; meeting: { day: string; facesToRead: number };
  plan: Plan; settings: { newReps: number; firstCleanReps: number; yesterdayReps: number; treatmentLineReps: number };
  trackChange: TrackChange;
  stageProgress: { stage: number; memorized: number; total: number; ready: boolean; awaitingFinal: boolean; graduated: boolean } | null;
  gami?: { streakCurrent: number; streakLongest: number; badgeCount: number; latestBadge: { nameAr: string; emoji: string | null; kind?: string } | null } | null;
  tilawaEnabled?: boolean;
  tilawaModelSize?: "full" | "lite";
  faceRanges?: Record<number, { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number }>;
  lineMapForTilawa?: TilawaLineMap;
}

async function token(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

/** «الوجه ٥» أو «الأوجه ٢–٤ (٣ أوجه)». */
const fill = (text: string, vars: Record<string, string | number>) =>
  Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, typeof v === "number" ? arNum(v) : v), text);

const NEW_COUNT = new Set(["NEW_REP", "NEW_ERROR", "NEW_UNDO"]);

/** ما تعدّه شاشة التكرار: وجهٌ جديد، أو وجه أمس، أو موضع علاج. */
type Counting = { kind: "NEW" | "YESTERDAY"; page: number } | { kind: "TREATMENT"; page: number; lineNo: number };

export default function MuddakirHafizPage() {
  const { formatAyah } = useFormat();
  const t = useT("muddakir");
  const { faceCount, stageLabel, stepsCount, timesCount } = useMuddakirText();
  const facesLabel = (a: number[]) =>
    a.length === 1 ? `${t("face")} ${arNum(a[0])}` : `${t("facesWord")} ${arNum(Math.min(...a))}–${arNum(Math.max(...a))} (${faceCount(a.length)})`;
  const { me } = useMe();
  const [view, setView] = useState<TodayView | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "unauth" | "error" | "suspended" | "pledge">("loading");
  const [online, setOnline] = useState(true);
  const [events, setEvents] = useState<QueuedEvent[]>([]);
  const [errModal, setErrModal] = useState<null | "RIBAT" | "REVIEW">(null);
  const [errPage, setErrPage] = useState(""); const [errLine, setErrLine] = useState("");
  const [excuseOpen, setExcuseOpen] = useState(false);
  const [reqTrack, setReqTrack] = useState("");
  const [trackOpen, setTrackOpen] = useState(false);
  const [earlyOpen, setEarlyOpen] = useState(false);
  const [trackSent, setTrackSent] = useState<number | null>(null);
  const [makeupOpen, setMakeupOpen] = useState(false);
  const [counting, setCounting] = useState<Counting | null>(null);
  const queueRef = useRef<EventQueue | null>(null);

  // ── طابور الأحداث (IndexedDB) ──
  const queue = () => {
    if (!queueRef.current) queueRef.current = new EventQueue(new IdbQueueStore());
    return queueRef.current;
  };

  const refreshEvents = useCallback(async () => {
    try { setEvents(await queue().all()); } catch { /* بلا IndexedDB */ }
  }, []);

  const sendEvents = useCallback(async (evs: DeviceEventInput[]) => {
    const tok = await token();
    if (!tok) throw new Error("no-token");
    const res = await fetch("/api/muddakir/events", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tok}` },
      body: JSON.stringify({ events: evs }),
    });
    if (!res.ok) throw new Error(`send-${res.status}`);
  }, []);

  const flush = useCallback(async () => {
    try { await queue().flush(sendEvents); await refreshEvents(); } catch { /* بلا اتّصال — يبقى في الطابور */ }
  }, [sendEvents, refreshEvents]);

  const loadView = useCallback(async () => {
    try {
      const tok = await token();
      if (!tok) { setStatus("unauth"); return; }
      const res = await fetch("/api/muddakir/today", { headers: { authorization: `Bearer ${tok}` } });
      const key = res.status === 403 ? ((await res.json().catch(() => ({}))) as { key?: string }).key : undefined;
      if (key === "hafizSuspended") { setStatus("suspended"); return; }
      if (key === "hafizPledgeDue" || key === "hafizMeetingStopped") { setStatus("pledge"); return; } // شاشته فوق الصفحة (PledgeGate)
      if (res.status === 401 || res.status === 403) { setStatus("unauth"); return; }
      if (!res.ok) throw new Error(`today-${res.status}`);
      setView((await res.json()) as TodayView);
      setStatus("ready");
    } catch { setStatus((s) => (s === "loading" ? "error" : s)); } // تعذّر التحديث: تبقى الشاشة المعروضة
  }, []);

  useEffect(() => {
    // الـService Worker الآن موحَّدٌ للمنصّة (مُسجَّلٌ من التخطيط العام في /sw.js، ويحوي
    // استثناء /api/muddakir/today نفسه للعمل بلا إنترنت). لا تسجيل خاصٌّ هنا بعد الآن.
    setOnline(navigator.onLine);
    void refreshEvents();
    void loadView();
    const onOnline = () => { setOnline(true); void flush(); void loadView(); };
    const onOffline = () => setOnline(false);
    const onVisible = () => { if (document.visibilityState === "visible") { void flush(); if (navigator.onLine) void loadView(); } }; // مزامنة iOS عند الفتح
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
    void flush();
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── العدّادات محليّةٌ وفوريّة: طيّ أحداث اليوم المحفوظة (تبقى بعد إعادة التحميل) ──
  const dayDate = view?.dayDate ?? makkahDayDate(new Date());
  const counters = useMemo(() => {
    const setAt = view?.positionSetAt ? Date.parse(view.positionSetAt) : 0;
    const todays = events.filter((e) => makkahDayDate(new Date(e.occurredAt)) === dayDate
      && !(NEW_COUNT.has(e.type) && Date.parse(e.occurredAt) <= setAt)).map(toFoldEvent);
    return foldDay(todays, view?.settings?.firstCleanReps ?? 3);
  }, [events, dayDate, view]);
  const treatCount = (page: number, lineNo: number) =>
    events.filter((e) => e.type === "TREATMENT_REP" && e.payload?.page === page && e.payload?.lineNo === lineNo && makkahDayDate(new Date(e.occurredAt)) === dayDate).length;

  const emit = useCallback(async (type: string, payload: Record<string, unknown> | null = null) => {
    const e = buildEvent(type, payload, browserDeps);
    setEvents((prev) => [...prev, { ...e, sent: false }]); // تحديثٌ فوريٌّ محلّيّ
    try { await queue().enqueue(e); } catch { /* بلا IndexedDB */ }
    if (navigator.onLine) void flush();
  }, [flush]);

  // §١٣ PR3: يفتح نافذة تسجيل الخطأ القائمة مُعبَّأةً من المُحدِّد.
  const openLocatedError = useCallback((page: number, lineNo: number, source: "RIBAT" | "REVIEW") => {
    setErrPage(String(page));
    setErrLine(String(lineNo));
    setErrModal(source);
  }, []);

  if (status === "unauth")
    return <Center><p>{t("hafizOnlyNote")}</p><a href="/login" style={{ color: ui.color.primary, fontWeight: 600 }}>{t("login")}</a></Center>;
  if (status === "loading") return <Center><p style={{ color: ui.color.muted }}>{t("loading")}</p></Center>;
  if (status === "error" || (!view && status !== "suspended" && status !== "pledge")) return <Center><p style={{ color: ui.color.danger }}>{t("loadFailed")}</p><Button size="sm" onClick={() => void loadView()}>{t("retry")}</Button></Center>;

  const shell = (children: React.ReactNode, after?: React.ReactNode) => (
    <div className={css.theme}>
      <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff ?? []} isHafiz={me?.isMuddakirHafiz} userName={me?.name} activeHref="/muddakir" noHero={status === "suspended" || status === "pledge"} title={t("programName")} headerExtra={<OnlineState online={online} />}>
        <DeputyNotices /><QuranDayTurn />{status === "suspended" || status === "pledge" ? children : <TrialHome>{children}</TrialHome>}<PointsLink /><BaydarLink /><SimpleScreenLink />{after}
      </AppShell>
    </div>
  );

  if (status === "pledge") return shell(<div className={css.page}><MyPledges stopped onRefresh={() => void loadView()} /></div>);
  if (status === "suspended" || !view) return shell(<div className={css.page}><QuranDayMine suspended onChange={() => void loadView()} /></div>);

  // طور التثبيت/الدائم (§١٢): شاشة الورد بدل خطّة الحفظ.
  if (view.phase && view.phase !== "MEMORIZE" && view.ward) {
    const wardDoneToday = events.filter((e) => e.type === "WARD_COMPLETE" && makkahDayDate(new Date(e.occurredAt)) === view.ward!.dayDate).length;
    return shell(<><KhatmCard studentId="me" /><WardHome ward={view.ward} doneToday={wardDoneToday} gami={view.gami} onComplete={() => void emit("WARD_COMPLETE")} /></>, <><MistakeSpots studentId="me" fold /><QuranDayMine /><MyPledges /></>);
  }

  const { stage, plan, settings, trackChange } = view;
  const completed = counters.completedAtMs != null || view.status === "COMPLETE" || view.status === "MADE_UP";
  const excused = counters.excuseReason != null || plan.excused;
  const madeUp = !!plan.makeup && counters.makeupForDate === plan.makeup.forDate;
  const newFaces = view.reviewOnly || excused ? [] : plan.newFaces;
  const face = (page: number) => counters.faces.get(page) ?? { reps: 0, repErrors: 0, yesterdayReps: 0 };
  const newRange = plan.newRange && formatAyah(plan.newRange.fromSurah, plan.newRange.fromAyah, plan.newRange.toSurah, plan.newRange.toAyah);
  const ayah = (a: AyahPos | null) => a && formatAyah(a.surah, a.ayah);

  /** زرّ فتح شاشة التكرار: يبدأ أو يكمل أو يخبر بالتمام. */
  const repsButton = (c: Counting, value: number, total: number) => (
    <button type="button" className={`${css.btn} ${css.big} ${value >= total ? css.quiet : css.main}`} onClick={() => setCounting(c)}>
      {fill(t(value >= total ? "repsDone" : value > 0 ? "continueReps" : "startReps"), { value, total, times: timesCount(total) })}
    </button>
  );
  const mushaf = (page: number, range?: Plan["newRange"]) => <MushafButton page={page} ranges={range ? [range] : undefined} studentId="me" className={css.btn} />;
  const locator = (pages: number[], source: "RIBAT" | "REVIEW") => view.tilawaEnabled && view.lineMapForTilawa && pages.length > 0 && (
    <TilawaLocator
      lineMap={Object.fromEntries(pages.filter((p) => view.lineMapForTilawa![p]).map((p) => [p, view.lineMapForTilawa![p]]))}
      modelSize={view.tilawaModelSize ?? "full"}
      onLocatedError={(page, lineNo) => openLocatedError(page, lineNo, source)}
    />
  );
  const doneButton = (done: boolean, label: string, type: string) => (
    <button type="button" className={`${css.btn} ${css.big} ${done ? css.quiet : css.main}`} disabled={done} onClick={() => void emit(type)}>{done ? t("done") : label}</button>
  );

  // ترتيب اليوم (§٣). الخطوة الفارغة تُطوى حين يحين دورها، لا قبله.
  const steps: (StepItem & { empty?: boolean })[] = [
    ...(plan.yesterday.length ? [{
      key: "yesterday", title: t("pillarYesterday"), sub: t("yesterdaySub"),
      done: plan.yesterday.every((p) => face(p).yesterdayReps >= settings.yesterdayReps),
      body: (
        <>
          {plan.yesterday.map((page) => (
            <div key={page} className={css.face}>
              <p className={css.title}>{t("face")} {arNum(page)}</p>
              {repsButton({ kind: "YESTERDAY", page }, face(page).yesterdayReps, settings.yesterdayReps)}
              {mushaf(page, view.faceRanges?.[page])}
            </div>
          ))}
          {plan.yesterdayLinkingAyah && <LinkingAyah text={ayah(plan.yesterdayLinkingAyah)!} />}
        </>
      ),
    }] : []),
    {
      key: "new", title: t("newTitle"), empty: newFaces.length === 0,
      sub: view.reviewOnly ? t("reviewOnlyNote") : excused ? t("excusedNote") : newFaces.length === 0 ? t("noNewToday") : newRange ?? facesLabel(newFaces),
      done: newFaces.length > 0 && newFaces.every((p) => face(p).reps >= settings.newReps),
      body: newFaces.length === 0 ? <p className={css.sub}>{t("noNewToday")}</p> : (
        <>
          <ul className={css.chips}><li>{t("stepListen")}</li><li>{t("stepMemorize")}</li><li>{t("stepRecord")}</li></ul>
          {newFaces.map((page) => (
            <div key={page} className={css.face}>
              <p className={css.title}>{t("face")} {arNum(page)}</p>
              {repsButton({ kind: "NEW", page }, face(page).reps, settings.newReps)}
              {mushaf(page, view.faceRanges?.[page])}
            </div>
          ))}
          {plan.linkingAyah && <LinkingAyah text={ayah(plan.linkingAyah)!} />}
        </>
      ),
    },
    {
      key: "ribat", title: t("pillarRibat"), sub: plan.ribat.length ? t("ribatSub") : t("noRibatToday"), empty: plan.ribat.length === 0, done: counters.ribatDone,
      body: (
        <>
          <p className={css.title}>{plan.ribat.length ? facesLabel(plan.ribat) : t("noRibatToday")}</p>
          {plan.ribat.length > 0 && mushaf(plan.ribat[0]!)}
          {doneButton(counters.ribatDone, t("finishRibat"), "RIBAT_DONE")}
          <button type="button" className={css.btn} onClick={() => setErrModal("RIBAT")}>{t("recordErrorPos")}</button>
          {locator(plan.ribat, "RIBAT")}
        </>
      ),
    },
    {
      key: "review", title: t("pillarReview"), sub: plan.reviewSlice.length ? t("todaySlice") : t("noReviewToday"), empty: plan.reviewSlice.length === 0, done: counters.reviewDone,
      body: (
        <>
          <p className={css.title}>{plan.reviewSlice.length ? facesLabel(plan.reviewSlice) : t("noReviewToday")}</p>
          {plan.reviewSlice.length > 0 && mushaf(plan.reviewSlice[0]!)}
          {doneButton(counters.reviewDone, t("finishReview"), "REVIEW_DONE")}
          {locator(plan.reviewSlice, "REVIEW")}
        </>
      ),
    },
    {
      key: "errors", title: t("pillarErrors"), empty: plan.openTreatments.length === 0,
      sub: plan.openTreatments.length ? `${t("openErrorsCount")}: ${arNum(plan.openTreatments.length)}` : t("noErrorsNow"),
      done: plan.openTreatments.length > 0 && plan.openTreatments.every((o) => treatCount(o.page, o.lineNo) >= settings.treatmentLineReps),
      body: plan.openTreatments.length === 0 ? <p className={css.sub}>{t("noErrorsNow")}</p> : plan.openTreatments.map((o) => (
        <div key={`${o.page}-${o.lineNo}`} className={css.face}>
          <p className={css.title}>{t("pageWord")} {arNum(o.page)} · {t("lineWord")} {arNum(o.lineNo)}</p>
          {repsButton({ kind: "TREATMENT", page: o.page, lineNo: o.lineNo }, treatCount(o.page, o.lineNo), settings.treatmentLineReps)}
          {mushaf(o.page)}
        </div>
      )),
    },
  ];
  // أُتمّ اليوم من جهازٍ آخر: لا تفصيل هنا لما أُنجز، فتُعرض الخطوات تامّة. وإلا فالمُنجَز وحده.
  const doneElsewhere = completed && counters.completedAtMs == null;
  let reached = true;
  for (const s of steps) { s.done = doneElsewhere || s.done || (!!s.empty && reached); reached = reached && s.done; }
  const doneSteps = steps.filter((s) => s.done).length;
  /** الباقي عليه فعلاً: الخطوة الفارغة لا تُعدّ. */
  const remaining = steps.filter((s) => !s.done && !s.empty);

  const progress = view.stageProgress;
  const stageNote = progress?.graduated ? t("graduatedLabel") : progress?.awaitingFinal ? t("awaitingFinal") : progress?.ready ? t("stageReady") : null;

  return shell(
    <div className={css.page}>
      <KhatmCard studentId="me" />
      <Hero title={t("wardTitle")} done={doneSteps} total={steps.length} note={stageNote} gami={view.gami}
        lines={stage ? [
          `${stageLabel(stage.number)} · ${t("juzRange")} ${arNum(stage.startJuz)}–${arNum(stage.endJuz)}`,
          `${t("face")} ${arNum(stage.faceInStage)} ${t("loadWord")} ${arNum(stage.stageTotal)} · ${t("track")} ${arNum(view.track)}`,
        ] : [`${t("track")} ${arNum(view.track)}`]} />

      {/* قضاء الأمس (§٥): يُعرض ما فات أوّلاً، ثمّ يُسجَّل القضاء */}
      {plan.makeup && (
        <section className={css.card} data-testid="makeup">
          <div className={css.between}>
            <div><h2 className={css.title}>{madeUp ? t("makeupDone") : t("makeupTitle")}</h2>{!madeUp && <p className={css.sub}>{t("makeupDeadline")}</p>}</div>
            {!madeUp && !makeupOpen && <button type="button" className={`${css.btn} ${css.outline}`} onClick={() => setMakeupOpen(true)}>{t("makeupOpen")}</button>}
          </div>
          {!madeUp && makeupOpen && (
            <div style={{ display: "flex", flexDirection: "column", gap: sp(3), marginTop: sp(3) }}>
              <p className={css.sub}>{t("makeupWhat")}</p>
              {plan.makeup.newFromPage != null && (
                <p className={css.title}>{t("makeupNewFaces")}: {t("face")} {arNum(plan.makeup.newFromPage)}{plan.makeup.newToPage != null && plan.makeup.newToPage !== plan.makeup.newFromPage ? `–${arNum(plan.makeup.newToPage)}` : ""}</p>
              )}
              <button type="button" className={`${css.btn} ${css.big} ${css.main}`} onClick={() => void emit("MAKEUP_COMPLETE", { makeupForDate: plan.makeup!.forDate })}>{t("makeupFinish")}</button>
            </div>
          )}
        </section>
      )}

      <h2 className={css.heading}>{t("stepsTitle")}</h2>
      <Steps items={steps} finished={completed} />

      <p className={css.strip}><strong>{t("meetingReminder")}:</strong> {fill(t("meetingWillRead"), { faces: view.meeting.facesToRead > 0 ? faceCount(view.meeting.facesToRead) : t("meetingYourFaces") })}</p>

      <div className={css.actions}>
        <button type="button" className={css.btn} onClick={() => setExcuseOpen(true)}>{t("excuseBtn")}</button>
        <button type="button" className={`${css.btn} ${doneSteps === steps.length && !completed ? css.main : css.quiet}`} disabled={completed} onClick={() => (remaining.length ? setEarlyOpen(true) : void emit("DAY_COMPLETE"))}>
          {completed ? t("dayCompleted") : t("completeDay")}
        </button>
      </div>
      <button type="button" className={css.link} onClick={() => setTrackOpen(true)}>{t("trackChangeTitle")}</button>
      <MistakeSpots studentId="me" fold />
      <QuranDayMine /><MyPledges />

      {counting && (() => {
        const { page } = counting;
        const isNew = counting.kind === "NEW", isTreat = counting.kind === "TREATMENT";
        const faces = isNew ? newFaces : plan.yesterday;
        const c = face(page);
        const passage = view.faceRanges?.[page];
        const tap = () => void (isTreat ? emit("TREATMENT_REP", { page, lineNo: counting.lineNo }) : emit(isNew ? "NEW_REP" : "YESTERDAY_REP", { page }));
        return (
          <CountScreen
            title={isTreat ? `${t("pillarErrors")} · ${t("pageWord")} ${arNum(page)} · ${t("lineWord")} ${arNum(counting.lineNo)}` : `${isNew ? t("newTitle") : t("pillarYesterday")} · ${t("face")} ${arNum(page)}`}
            range={isTreat ? null : passage ? formatAyah(passage.fromSurah, passage.fromAyah, passage.toSurah, passage.toAyah) : isNew && faces.length === 1 ? newRange : null}
            value={isTreat ? treatCount(page, counting.lineNo) : isNew ? c.reps : c.yesterdayReps}
            total={isTreat ? settings.treatmentLineReps : isNew ? settings.newReps : settings.yesterdayReps}
            hint={isNew && c.reps < settings.firstCleanReps ? fill(t("countFirstClean"), { times: timesCount(settings.firstCleanReps) }) : null}
            linking={!isTreat && faces[faces.length - 1] === page ? ayah(isNew ? plan.linkingAyah : plan.yesterdayLinkingAyah) : null}
            mistakes={isNew ? { count: c.repErrors, onWrong: () => void emit("NEW_ERROR", { page }), onUndo: () => void emit("NEW_UNDO", { page }) } : undefined}
            onTap={tap} onClose={() => setCounting(null)}>
            {!isTreat && view.tilawaEnabled && passage && (
              <div className={css.tilawa}>
                <TilawaCounter passage={passage} modelSize={view.tilawaModelSize ?? "full"} onCleanPass={tap} onError={() => void emit("NEW_ERROR", { page })} />
              </div>
            )}
          </CountScreen>
        );
      })()}

      {/* الإتمام يُغلق اليوم ويُحسب تامّاً (§٥): يُنبَّه من بقيت عليه خطوات */}
      {earlyOpen && !completed && (
        <Modal open onClose={() => setEarlyOpen(false)} title={t("earlyTitle")}>
          <div style={{ display: "flex", flexDirection: "column", gap: sp(3), color: ui.color.text }}>
            <p className={css.title}>{fill(t("earlyRemaining"), { steps: stepsCount(remaining.length) })}</p>
            <ul className={css.strip} style={{ listStyle: "none" }}>{remaining.map((s) => <li key={s.key}>{s.title}</li>)}</ul>
            <p className={css.sub}>{t("earlyWarning")}</p>
            <button type="button" className={`${css.btn} ${css.big} ${css.main}`} onClick={() => setEarlyOpen(false)}>{t("countBack")}</button>
            <button type="button" className={css.btn} onClick={() => { setEarlyOpen(false); void emit("DAY_COMPLETE"); }}>{t("earlyConfirm")}</button>
          </div>
        </Modal>
      )}

      {/* تغيير المسار (§٤٫١): طلبُ الحافظ يُقرّه المشرف */}
      {trackOpen && (
        <Modal open onClose={() => setTrackOpen(false)} title={t("trackChangeTitle")}>
          <div style={{ display: "flex", flexDirection: "column", gap: sp(3) }}>
            <p className={css.sub}>{t("track")}: {arNum(view.track)} {t("facesPerDay")}</p>
            {trackChange.pendingTrack != null ? (
              <p className={css.strip}>{t("trackPendingNote")} {trackChange.effectiveFrom ? arNum(trackChange.effectiveFrom) : "—"} — {t("track")} {arNum(trackChange.pendingTrack)}</p>
            ) : trackChange.requestedTrack != null || trackSent != null ? (
              <p className={css.strip}>{t("trackRequestSent")} ({t("track")} {arNum(trackChange.requestedTrack ?? trackSent!)})</p>
            ) : (
              <>
                <Select value={reqTrack} onChange={(e) => setReqTrack(e.target.value)} aria-label={t("trackChangeTitle")}>
                  <option value="">— {t("track")} —</option>
                  {trackChange.tracks.filter((n) => n !== view.track).map((n) => <option key={n} value={n}>{arNum(n)} {t("facesPerDay")}</option>)}
                </Select>
                <button type="button" className={`${css.btn} ${css.main}`} disabled={!reqTrack} onClick={() => { void emit("TRACK_CHANGE_REQUEST", { track: Number(reqTrack) }); setTrackSent(Number(reqTrack)); setReqTrack(""); }}>{t("requestTrackChange")}</button>
              </>
            )}
          </div>
        </Modal>
      )}

      {/* نافذة تسجيل موضع خطأ */}
      {errModal && (
        <Modal open onClose={() => setErrModal(null)} title={t("recordErrorPos")}>
          <div style={{ display: "flex", flexDirection: "column", gap: sp(2) }}>
            <Input inputMode="numeric" placeholder={t("pageWord")} value={errPage} onChange={(e) => setErrPage(e.target.value)} />
            <Input inputMode="numeric" placeholder={t("lineWord")} value={errLine} onChange={(e) => setErrLine(e.target.value)} />
            <div style={{ display: "flex", gap: sp(2) }}>
              <Button size="sm" disabled={!errPage || !errLine} onClick={() => { void emit("ERROR_OPEN", { page: Number(errPage), lineNo: Number(errLine), source: errModal }); setErrPage(""); setErrLine(""); setErrModal(null); }}>{t("save")}</Button>
              <Button size="sm" variant="ghost" onClick={() => setErrModal(null)}>{t("cancel")}</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* نافذة العذر */}
      {excuseOpen && (
        <Modal open onClose={() => setExcuseOpen(false)} title={t("excuseBtn")}>
          <div style={{ display: "flex", flexDirection: "column", gap: sp(2) }}>
            {(["ILLNESS", "TRAVEL", "EXAMS"] as const).map((r) => (
              <Button key={r} variant="ghost" onClick={() => { void emit("EXCUSE", { reason: r }); setExcuseOpen(false); }}>
                {t(r === "ILLNESS" ? "excuseIllness" : r === "TRAVEL" ? "excuseTravel" : "excuseExams")}
              </Button>
            ))}
          </div>
        </Modal>
      )}
    </div>,
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <main style={{ background: ui.color.bg, minHeight: "100dvh", fontFamily: ui.font, color: ui.color.text, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: sp(3) }}>{children}</main>;
}
