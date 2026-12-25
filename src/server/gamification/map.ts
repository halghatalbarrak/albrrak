import { AutoEventType, MuddakirDayStatus, MuddakirErrorSource, MuddakirFaceState, MuddakirPhase, ProgramKey, QaidahEvalResult, StageKind, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { isClassDay } from "@/lib/circle-days";
import { dayPortion, makkahDayDate, remainingFaces } from "@/lib/muddakir";
import { maraqiKey } from "@/lib/maraqi-order";
import { listAnnualHolidays } from "../annual-holidays";
import { lastRestart, loadMaraqiPhases, maraqiFrontierKey, phaseForFrontier } from "../maraqi-phase";
import { memorizedFrontier, trackPolicyAndUnits } from "../maraqi-consolidation";
import { latestPositionChange, loadPathStages } from "../muddakir-order";
import { getStageProgress } from "../muddakir-stages";
import { getWardView } from "../muddakir-ward";
import { getQaidahPosition } from "../qaidah-session";
import { getHold } from "../hasad-hold";
import { pointsValues } from "../points-values";
import { todayTarget, type AyahBound } from "../today-target";
import { unitsForTrack } from "../track-units";
import type { Roadmap, StationState } from "./roadmap";

// ═══════════════ خريطة الرحلة: محطّات المرحلة التي هو فيها ═══════════════
//
// عرضٌ فقط، من موضعه الفعليّ. المرحلة تُقسَم محطّاتٍ متساوية (٢٤ على الأكثر، وهي مواضع الصورة):
//   مراقي ⟵ مقاطع مساره في المرحلة · مُدَّكِر ⟵ أوجه المرحلة · القاعدة ⟵ دروسها · التثبيت ⟵ درجاته.
// النجوم من سجلّه: ٣ لمن أتقن كلّ مقاطع المحطّة من أوّل مرّة، و٢ لمن أتقن نصفها فأكثر، وإلّا ١.
// ومحطّةٌ اجتازها بلا سجلٍّ (التسكين) بلا نجوم.

export const MAP_STOPS = 24;

export type Stars = 1 | 2 | 3;
export interface MapStation {
  n: number;
  state: StationState;
  stars: Stars | null;
  range: AyahBound | null;
  pages: [number, number] | null;
  label: string | null;
  progress: { done: number; total: number } | null;
}
export interface ProgramMap { programKey: ProgramKey; /** المرحلة التي تعرضها الخريطة. */ stage: string | null; stations: MapStation[] }

export function starsOf(clean: number, all: number): Stars | null {
  if (!all) return null;
  return clean === all ? 3 : clean * 2 >= all ? 2 : 1;
}

/** يقسم القائمة إلى محطّاتٍ متقاربة الحجم، بترتيبها. */
export function split<T>(rows: readonly T[], max = MAP_STOPS): T[][] {
  const n = Math.min(max, rows.length);
  return Array.from({ length: n }, (_, i) => rows.slice(Math.floor((i * rows.length) / n), Math.floor(((i + 1) * rows.length) / n)));
}

const plain = (n: number, state: StationState): MapStation => ({ n, state, stars: null, range: null, pages: null, label: null, progress: null });

/** المنجَز منها أوّلاً، ثمّ الحاليّة، ثمّ المقفلة. */
function lay<T>(groups: T[][], done: (row: T) => boolean, more: (group: T[]) => Partial<MapStation>): MapStation[] {
  const current = groups.findIndex((g) => !g.every(done));
  return groups.map((g, i) => {
    const state: StationState = current < 0 || i < current ? "DONE" : i === current ? "CURRENT" : "LOCKED";
    const extra = more(g);
    return { ...plain(i + 1, state), ...extra, stars: state === "DONE" ? extra.stars ?? null : null, progress: state === "CURRENT" ? { done: g.filter(done).length, total: g.length } : null };
  });
}

const fromRoadmap = (r: Roadmap | undefined, from = 0): MapStation[] =>
  (r?.stations ?? []).slice(from).map((s, i) => ({ ...plain(i + 1, s.state), label: s.label, progress: s.progress ?? null }));

async function maraqiStations(studentId: string, roadmap: Roadmap | undefined, db: PrismaClient): Promise<{ stage: string | null; stations: MapStation[] }> {
  const [phases, restart, policy] = await Promise.all([loadMaraqiPhases(db), lastRestart(db, studentId), trackPolicyAndUnits(studentId, db)]);
  // من أُعيد بعد الحصاد فموضعه بعد الإعادة، وإلّا فأبعد ما بلغه مع التسكين.
  const frontier = restart ? await maraqiFrontierKey(db, studentId) : await memorizedFrontier(studentId, db);
  const phase = phaseForFrontier(frontier, phases);
  let units = policy.units;
  if (!units.length) { // لم يُسنَد له مسارٌ بعد: خريطة المسار الأوّل
    const first = await db.track.findFirst({ where: { isActive: true, program: { key: ProgramKey.MARAQI } }, orderBy: { ordinal: "asc" }, select: { id: true } });
    units = first ? await unitsForTrack(first.id, db) : [];
  }
  const before = phase ? phases[phases.indexOf(phase) - 1]?.endKey ?? -1 : -1;
  const rows = units
    .map((u) => ({ from: maraqiKey(u.startSurah, u.startAyah), to: maraqiKey(u.endSurah, u.endAyah), u }))
    .filter((x) => phase && x.from > before && x.from <= phase.endKey);
  if (!phase || !rows.length) return { stage: phase?.nameAr ?? null, stations: fromRoadmap(roadmap) };

  const sessions = (await db.dailySession.findMany({
    where: { studentId, hifzFromSurah: { not: null }, hifzToSurah: { not: null }, ...(restart ? { date: { gte: restart.since } } : {}) },
    select: { hifzFromSurah: true, hifzFromAyah: true, hifzToSurah: true, hifzToAyah: true, hifzAttempts: true, hifzMastered: true },
  })).map((s) => ({ from: maraqiKey(s.hifzFromSurah!, s.hifzFromAyah ?? 1), to: maraqiKey(s.hifzToSurah!, s.hifzToAyah ?? 1), clean: s.hifzMastered !== false && (s.hifzAttempts ?? 1) <= 1 }));

  const stations = lay(split(rows), (x) => frontier !== null && x.to <= frontier, (g) => {
    const [first, last] = [g[0]!, g[g.length - 1]!];
    const heard = sessions.filter((s) => s.from <= last.to && s.to >= first.from);
    return {
      range: { fromSurah: first.u.startSurah, fromAyah: first.u.startAyah, toSurah: last.u.endSurah, toAyah: last.u.endAyah },
      stars: starsOf(heard.filter((s) => s.clean).length, heard.length),
    };
  });
  return { stage: phase.nameAr, stations };
}

async function qaidahStations(studentId: string, roadmap: Roadmap | undefined, db: PrismaClient): Promise<MapStation[]> {
  const [lessons, evals] = await Promise.all([
    db.stage.findMany({ where: { kind: StageKind.LESSON, program: { key: ProgramKey.QAIDAH_MADANIYYAH } }, orderBy: { ordinal: "asc" }, select: { id: true } }),
    db.qaidahDailyEval.findMany({ where: { studentId, result: { not: QaidahEvalResult.DEFERRED } }, select: { lessonId: true, result: true } }),
  ]);
  return fromRoadmap(roadmap).map((s, i) => {
    if (s.state !== "DONE") return s;
    const mine = evals.filter((e) => e.lessonId === lessons[i]?.id);
    return { ...s, stars: starsOf(mine.filter((e) => e.result === QaidahEvalResult.MASTERED).length, mine.length) };
  });
}

async function muddakirStations(studentId: string, roadmap: Roadmap | undefined, db: PrismaClient): Promise<{ stage: string | null; stations: MapStation[] }> {
  const profile = await db.muddakirProfile.findUnique({ where: { studentId }, select: { phase: true, fromNas: true } });
  const stage = roadmap?.stations.find((s) => s.state === "CURRENT")?.label ?? null;
  if (profile?.phase !== MuddakirPhase.MEMORIZE) return { stage, stations: fromRoadmap(roadmap, 6) }; // درجات التثبيت ثمّ الورد الدائم
  const at = await getStageProgress(studentId, db);
  const inStage = { gte: at.startPage, lte: at.endPage };
  const [faces, errors] = await Promise.all([
    db.muddakirFace.findMany({ where: { studentId, page: inStage, state: { not: MuddakirFaceState.NEW } }, select: { page: true } }),
    // أخطاء المشرف والمختبِر وحدها، كأوسمة الإتقان: لا يُعاقَب من صدق في عدّ أخطائه.
    db.muddakirError.findMany({ where: { studentId, page: inStage, source: { in: [MuddakirErrorSource.SUPERVISOR, MuddakirErrorSource.EXAMINER] } }, select: { page: true } }),
  ]);
  const [done, wrong] = [new Set(faces.map((f) => f.page)), new Set(errors.map((e) => e.page))];
  const pages = Array.from({ length: at.endPage - at.startPage + 1 }, (_, i) => at.startPage + i);
  return { stage, stations: lay(split(pages), (p) => done.has(p), (g) => ({ pages: [g[0]!, g[g.length - 1]!], stars: starsOf(g.filter((p) => !wrong.has(p)).length, g.length) })) };
}

/** خريطة كلّ برنامجٍ هو فيه. ومن لا قيد له فخريطة مراقي من أوّلها. */
export async function programMaps(studentId: string, programs: ProgramKey[], roadmaps: Roadmap[], db: PrismaClient = prisma): Promise<ProgramMap[]> {
  const of = (key: ProgramKey) => roadmaps.find((r) => r.programKey === key);
  return Promise.all((programs.length ? programs : [ProgramKey.MARAQI]).map(async (programKey): Promise<ProgramMap> => {
    const roadmap = of(programKey);
    if (programKey === ProgramKey.MARAQI) return { programKey, ...(await maraqiStations(studentId, roadmap, db)) };
    if (programKey === ProgramKey.MUDDAKIR && roadmap) return { programKey, ...(await muddakirStations(studentId, roadmap, db)) };
    if (programKey === ProgramKey.QAIDAH_MADANIYYAH) return { programKey, stage: null, stations: await qaidahStations(studentId, roadmap, db) };
    return { programKey, stage: null, stations: fromRoadmap(roadmap) };
  }));
}

// ── مهمّتي اليوم ──

export interface JourneyTask {
  kind: "HIFZ" | "TARSEEKH" | "MURAJAAH" | "LESSON" | "RIBAT" | "WARD";
  done: boolean;
  range: AyahBound | null;
  pages: [number, number] | null;
  /** عدد المقاطع، لما لا يجمعه نطاقٌ واحد. */
  units: number | null;
  label: string | null;
}
export interface JourneyToday { tasks: JourneyTask[]; /** بنود النقاط المربوطة بأعمال برنامجه، بقيمها. */ points: { nameAr: string; value: number }[]; /** موقوفٌ حفظه للحصاد. */ hold: { awaitingApproval: boolean } | null }

const task = (kind: JourneyTask["kind"], done: boolean, more: Partial<JourneyTask> = {}): JourneyTask => ({ kind, done, range: null, pages: null, units: null, label: null, ...more });
const ends = (pages: number[]): [number, number] | null => (pages.length ? [Math.min(...pages), Math.max(...pages)] : null);

async function maraqiToday(studentId: string, day: string, db: PrismaClient): Promise<JourneyTask[]> {
  if (!isClassDay(day, await listAnnualHolidays(db))) return [];
  const [target, s] = await Promise.all([
    todayTarget(studentId, day, db),
    db.dailySession.findUnique({ where: { studentId_date: { studentId, date: new Date(`${day}T00:00:00Z`) } } }),
  ]);
  if (target.status !== "ACTIVE") return [];
  const out: JourneyTask[] = [];
  const heard = s?.hifzFromSurah != null && s.hifzToSurah != null && s.hifzMastered !== false;
  const next = target.newHifz && "bound" in target.newHifz ? target.newHifz.bound : null;
  if (heard) out.push(task("HIFZ", true, { range: { fromSurah: s.hifzFromSurah!, fromAyah: s.hifzFromAyah ?? 1, toSurah: s.hifzToSurah!, toAyah: s.hifzToAyah ?? 1 } }));
  else if (next) out.push(task("HIFZ", false, { range: next }));
  const last = target.tarseekh;
  if (last.length) out.push(task("TARSEEKH", !!s?.tarseekhDone, { range: { fromSurah: last[0]!.fromSurah, fromAyah: last[0]!.fromAyah, toSurah: last[last.length - 1]!.toSurah, toAyah: last[last.length - 1]!.toAyah } }));
  const share = target.murajaah?.todaySlice.length ?? 0;
  if (share) out.push(task("MURAJAAH", !!s?.murajaahDone, { units: share }));
  return out;
}

async function muddakirToday(studentId: string, day: string, db: PrismaClient, now: Date): Promise<JourneyTask[]> {
  const profile = await db.muddakirProfile.findUnique({ where: { studentId } });
  if (!profile) return [];
  const complete = (s: MuddakirDayStatus | undefined) => s === MuddakirDayStatus.COMPLETE;
  if (profile.phase !== MuddakirPhase.MEMORIZE) {
    const ward = await getWardView(studentId, db, now);
    const w = ward.wards;
    return w.length ? [task("WARD", complete(ward.status), { range: { ...w[0]!.bound, toSurah: w[w.length - 1]!.bound.toSurah, toAyah: w[w.length - 1]!.bound.toAyah } })] : [];
  }
  const [row, faces, stages, change] = await Promise.all([
    db.muddakirDay.findUnique({ where: { studentId_dayDate: { studentId, dayDate: new Date(`${day}T00:00:00Z`) } } }),
    db.muddakirFace.findMany({ where: { studentId, state: { not: MuddakirFaceState.NEW } }, select: { page: true, state: true, firstMemorizedOn: true } }),
    loadPathStages(db), latestPositionChange(db, studentId),
  ]);
  const newToday = faces.filter((f) => f.state !== MuddakirFaceState.IN_REVIEW && f.firstMemorizedOn?.toISOString().slice(0, 10) === day).map((f) => f.page);
  const before = new Set(faces.map((f) => f.page).filter((p) => !newToday.includes(p)));
  const portion = profile.mode === "REVIEW_ONLY" || row?.excuseReason ? [] : dayPortion(remainingFaces(stages, profile.fromNas, before, change?.start ?? null), profile.track);
  const out: JourneyTask[] = [];
  if (portion.length) out.push(task("HIFZ", portion.every((p) => newToday.includes(p)), { pages: ends(portion) }));
  if (faces.some((f) => f.state !== MuddakirFaceState.IN_REVIEW && before.has(f.page))) out.push(task("RIBAT", complete(row?.status) || !!row?.ribatDone));
  if (faces.some((f) => f.state === MuddakirFaceState.IN_REVIEW)) out.push(task("MURAJAAH", complete(row?.status) || !!row?.reviewDone));
  return out;
}

async function qaidahToday(studentId: string, day: string, db: PrismaClient): Promise<JourneyTask[]> {
  const evaluated = await db.qaidahDailyEval.findUnique({ where: { studentId_date: { studentId, date: new Date(`${day}T00:00:00Z`) } } });
  if (evaluated?.result === QaidahEvalResult.MASTERED) {
    const lesson = await db.stage.findUnique({ where: { id: evaluated.lessonId }, select: { nameAr: true } });
    return [task("LESSON", true, { label: lesson?.nameAr ?? null })];
  }
  const at = await getQaidahPosition(studentId, db);
  return at.current && isClassDay(day, await listAnnualHolidays(db)) ? [task("LESSON", false, { label: at.current.lessonName })] : [];
}

const EARNS: Partial<Record<ProgramKey, AutoEventType[]>> = {
  MARAQI: [AutoEventType.HIFZ_DONE, AutoEventType.TARSEEKH_DONE, AutoEventType.MURAJAAH_DONE, AutoEventType.ATTENDANCE_PRESENT],
  QAIDAH_MADANIYYAH: [AutoEventType.QAIDAH_LESSON_MASTERED, AutoEventType.ATTENDANCE_PRESENT, AutoEventType.QAIDAH_COMPLETE],
};

export async function journeyToday(studentId: string, programs: ProgramKey[], db: PrismaClient = prisma, now: Date = new Date()): Promise<JourneyToday> {
  const day = makkahDayDate(now);
  const events = [...new Set(programs.flatMap((p) => EARNS[p] ?? []))];
  const [tasks, rules, hold, v] = await Promise.all([
    Promise.all(programs.map((p) => p === ProgramKey.MARAQI ? maraqiToday(studentId, day, db) : p === ProgramKey.MUDDAKIR ? muddakirToday(studentId, day, db, now)
      : p === ProgramKey.QAIDAH_MADANIYYAH ? qaidahToday(studentId, day, db) : [])),
    db.autoGrantRule.findMany({ where: { active: true, eventType: { in: events } }, select: { pointItemId: true, eventType: true } }),
    programs.includes(ProgramKey.MARAQI) ? getHold(studentId, db) : null, pointsValues(db),
  ]);
  rules.sort((a, b) => events.indexOf(a.eventType) - events.indexOf(b.eventType));
  const items = new Map((await db.pointItem.findMany({ where: { id: { in: rules.map((r) => r.pointItemId) }, active: true, deletedAt: null, value: { gt: 0 } }, select: { id: true, nameAr: true, value: true } })).map((i) => [i.id, i]));
  return { tasks: tasks.flat(), points: [
    ...(programs.includes(ProgramKey.MUDDAKIR) ? [{ nameAr: "ورد اليوم", value: v.ward }, { nameAr: "المراجعة", value: v.review }, { nameAr: "المداومة", value: v.streakBonus }] : []),
    ...rules.flatMap((r) => { const i = items.get(r.pointItemId); return i ? [{ nameAr: i.nameAr, value: i.value }] : []; }),
    ...(programs.includes(ProgramKey.MARAQI) ? [{ nameAr: "حصاد الحزب", value: v.hizbPass }, { nameAr: "حصاد المرحلة", value: v.stagePass }] : []),
  ].filter((p) => p.value > 0), hold };
}
