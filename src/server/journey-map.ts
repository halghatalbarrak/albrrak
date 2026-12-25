import { GuardianLinkStatus, MuddakirErrorSource, MuddakirPhase, ProgramKey, QaidahEvalResult, Role, StageKind, type PrismaClient } from "@prisma/client";

import { maraqiKey, pointOfKey, MARAQI_SURAH_ORDER, type AyahPoint } from "@/lib/maraqi-order";
import { prisma } from "@/lib/prisma";
import { aerr } from "./errors";
import { muddakirRoadmap, qaidahRoadmap, type StationState } from "./gamification/roadmap";
import { RANK_THRESHOLDS } from "./hasad-grading";
import { loadHizbKeys } from "./hasad-restart";
import { loadMaraqiPhases, maraqiFrontierKey, phaseForFrontier } from "./maraqi-phase";
import { loadHizb } from "./muddakir-order";
import { getStageProgress } from "./muddakir-stages";
import { SURAH_AYAH_COUNTS } from "./quran-ordinal";
import { assertReadsKhatm } from "./student-access";

// ═══════════════ خريطة «رحلتي» ═══════════════
// محطّات المرحلة الحاليّة لكلّ برنامجٍ يدرسه الطالب. عرضٌ فقط: المواضع من منطق كلّ برنامج، ولا رقم
// حزبٍ في الناتج. النجوم (٠–٣) من تقديرٍ مسجَّل: ما لم يُختبر فبلا نجوم.

const ADMIN_ROLES: Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER, Role.REGISTRAR];
export interface AyahSpan { from: AyahPoint; to: AyahPoint }
export interface JourneyStation {
  state: StationState;
  stars: number;
  /** حدودها من المصحف، أو اسمها في المنهج لما لا آيات له. */
  span?: AyahSpan; pages?: [number, number]; name?: string;
  progress?: { done: number; total: number };
}
/** `stage`: اسم المرحلة من المنهج، و`stageNo` رقمها في المُدَّكِر. */
export interface JourneyMapView { program: ProgramKey; stage: string | null; stageNo: number | null; stations: JourneyStation[] }

/** خرائط طالبٍ («me»: صاحب الحساب)، لمن يحقّ له. */
export async function readJourneyMaps(actor: { id: string; roles: Role[] }, wanted: string, db: PrismaClient = prisma): Promise<JourneyMapView[]> {
  if (wanted !== "me") {
    await assertReadsKhatm(actor, [wanted], ADMIN_ROLES, db);
    const maps = await journeyMaps(wanted, db);
    // وليّ الأمر لا يطّلع على المُدَّكِر (MUDDAKIR_RULES §٢).
    const guards = !actor.roles.some((r) => ADMIN_ROLES.includes(r)) && await db.guardianLink.count({ where: { studentId: wanted, guardianId: actor.id, status: { not: GuardianLinkStatus.UNLINKED } } });
    return guards ? maps.filter((m) => m.program !== ProgramKey.MUDDAKIR) : maps;
  }
  const me = await db.student.findFirst({ where: { userId: actor.id, deletedAt: null }, select: { id: true } });
  if (!me) throw aerr("studentOutOfScope");
  return journeyMaps(me.id, db);
}

export async function journeyMaps(studentId: string, db: PrismaClient = prisma): Promise<JourneyMapView[]> {
  const enrolled = await db.enrollment.findMany({ where: { studentId, endedAt: null, program: { isNot: null } }, select: { program: { select: { key: true } } } });
  const keys = new Set(enrolled.map((e) => e.program!.key));
  const maps = await Promise.all([
    muddakirMap(studentId, db),
    keys.has(ProgramKey.MARAQI) ? maraqiMap(studentId, db) : null,
    keys.has(ProgramKey.QAIDAH_MADANIYYAH) ? qaidahMap(studentId, db) : null,
  ]);
  return maps.filter((m): m is JourneyMapView => !!m && m.stations.length > 0);
}

const starsOfErrors = (n: number): number => (n <= RANK_THRESHOLDS.EXCELLENT_MAX ? 3 : n <= RANK_THRESHOLDS.PASS_MAX ? 2 : 1);

// ── مراقي: أحزاب المرحلة الحاليّة بترتيب الحفظ ──
const HASAD_STARS = { EXCELLENT: 3, PASS: 2, FAIL: 1 } as const;

function nextPoint(key: number): AyahPoint {
  const p = pointOfKey(key);
  if (p.ayah < SURAH_AYAH_COUNTS[p.surah]!) return { surah: p.surah, ayah: p.ayah + 1 };
  return { surah: MARAQI_SURAH_ORDER[MARAQI_SURAH_ORDER.indexOf(p.surah) + 1]!, ayah: 1 };
}

async function maraqiMap(studentId: string, db: PrismaClient): Promise<JourneyMapView | null> {
  const phases = await loadMaraqiPhases(db);
  const frontier = await maraqiFrontierKey(db, studentId);
  const phase = phaseForFrontier(frontier, phases);
  if (!phase) return null;
  const before = phases[phases.indexOf(phase) - 1]?.endKey ?? null;
  // الأحزاب تتداخل بترتيب الحفظ حيث يقطع الحدُّ سورة، فالمحطّة ما بين نهاية حزبٍ ونهاية تاليه.
  const inPhase = (await loadHizbKeys(db)).filter((h) => h.last <= phase.endKey && (before === null || h.last > before)).sort((a, b) => a.last - b.last);
  const ends: { key: number; hizb: string | null }[] = inPhase.map((h) => ({ key: h.last, hizb: h.id }));
  if (ends.at(-1)?.key !== phase.endKey) ends.push({ key: phase.endKey, hizb: null });

  const exams = await db.hasad.findMany({ where: { studentId, stageId: { in: inPhase.map((h) => h.id) }, result: { not: null } }, orderBy: [{ conductedAt: "asc" }, { attemptNo: "asc" }], select: { stageId: true, result: true } });
  const stars = new Map(exams.map((e) => [e.stageId, HASAD_STARS[e.result!]])); // آخر حصادٍ يغلب
  const current = ends.findIndex((e) => frontier === null || frontier < e.key);
  return {
    program: ProgramKey.MARAQI, stage: phase.nameAr, stageNo: null,
    stations: ends.map((e, i) => {
      const start = i ? ends[i - 1]!.key : before;
      const state: StationState = i === current ? "CURRENT" : current < 0 || i < current ? "DONE" : "LOCKED";
      return { state, stars: state === "DONE" && e.hizb ? stars.get(e.hizb) ?? 0 : 0, span: { from: start === null ? pointOfKey(maraqiKey(1, 1)) : nextPoint(start), to: pointOfKey(e.key) } };
    }),
  };
}

// ── المُدَّكِر: أحزاب مرحلته بصفحاتها، ثمّ درجات التثبيت بعد التخرّج ──
async function muddakirMap(studentId: string, db: PrismaClient): Promise<JourneyMapView | null> {
  const profile = await db.muddakirProfile.findUnique({ where: { studentId }, select: { phase: true } });
  if (!profile) return null;
  if (profile.phase !== MuddakirPhase.MEMORIZE) {
    const steps = (await muddakirRoadmap(studentId, db))!.stations.filter((s) => !s.key.startsWith("stage-"));
    return { program: ProgramKey.MUDDAKIR, stage: null, stageNo: null, stations: steps.map((s) => ({ state: s.state, stars: 0, name: s.label, progress: s.progress })) };
  }
  const p = await getStageProgress(studentId, db);
  const hizbs = (await loadHizb(db)).filter((h) => h.startPage >= p.startPage && h.endPage <= p.endPage);
  const inStage = { gte: p.startPage, lte: p.endPage };
  const [faces, heard, errors] = await Promise.all([
    db.mushafFace.findMany({ where: { page: inStage } }),
    db.muddakirFace.findMany({ where: { studentId, page: inStage, heardAt: { not: null } }, select: { page: true } }),
    // أخطاء من يسمع ويختبر وحدها: أخطاء الحافظ التي يسجّلها على نفسه للعلاج لا للتقدير.
    db.muddakirError.findMany({ where: { studentId, page: inStage, source: { in: [MuddakirErrorSource.SUPERVISOR, MuddakirErrorSource.EXAMINER] } }, select: { page: true } }),
  ]);
  const face = new Map(faces.map((f) => [f.page, f]));
  const now = p.left[0]?.[0] ?? null;
  return {
    program: ProgramKey.MUDDAKIR, stage: null, stageNo: p.stage,
    stations: hizbs.map((h) => {
      const has = (page: number) => page >= h.startPage && page <= h.endPage;
      const total = h.endPage - h.startPage + 1;
      const left = p.left.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, h.endPage) - Math.max(a, h.startPage) + 1), 0);
      const state: StationState = left === 0 ? "DONE" : now !== null && has(now) ? "CURRENT" : "LOCKED";
      const first = face.get(h.startPage), last = face.get(h.endPage);
      return {
        state, pages: [h.startPage, h.endPage],
        stars: state === "DONE" && heard.some((x) => has(x.page)) ? starsOfErrors(errors.filter((x) => has(x.page)).length) : 0,
        ...(first && last ? { span: { from: { surah: first.fromSurah, ayah: first.fromAyah }, to: { surah: last.toSurah, ayah: last.toAyah } } } : {}),
        ...(state === "CURRENT" ? { progress: { done: total - left, total } } : {}),
      };
    }),
  };
}

// ── القاعدة المدنية: دروسها، ونجوم الدرس بعدد مرّات «غير متقن» قبل إتقانه ──
async function qaidahMap(studentId: string, db: PrismaClient): Promise<JourneyMapView | null> {
  const roadmap = await qaidahRoadmap(studentId, db);
  if (!roadmap) return null;
  const [lessons, evals] = await Promise.all([
    db.stage.findMany({ where: { kind: StageKind.LESSON, program: { key: ProgramKey.QAIDAH_MADANIYYAH } }, orderBy: { ordinal: "asc" }, select: { id: true } }),
    db.qaidahDailyEval.findMany({ where: { studentId, result: { not: QaidahEvalResult.DEFERRED } }, select: { lessonId: true, result: true } }),
  ]);
  return {
    program: ProgramKey.QAIDAH_MADANIYYAH, stage: null, stageNo: null,
    stations: roadmap.stations.map((s, i) => {
      const mine = evals.filter((e) => e.lessonId === lessons[i]?.id);
      const passed = mine.some((e) => e.result === QaidahEvalResult.MASTERED);
      const retries = mine.filter((e) => e.result === QaidahEvalResult.NOT_MASTERED).length;
      return { state: s.state, name: s.label, stars: s.state === "DONE" && passed ? Math.max(1, 3 - retries) : 0 };
    }),
  };
}
