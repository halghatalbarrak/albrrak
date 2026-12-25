import {
  PlacementSource, ProgramHistoryReason, ProgramKey, ProgressState, Role, StageKind, StudentState,
  type Prisma, type PrismaClient,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { emitEvent } from "./events";
import { aerr, verr } from "./errors";
import { recordProgramEntry, closeProgramHistory, cancelPendingTransition, activeProgramId } from "./program-placement";
import { assignMaraqiTrackInTx } from "./track-assignment";
import { suggestTrackForStudent } from "./student-setup";
import { canSetFirstPosition } from "./circle-placement";
import { assertHifzOpen } from "./hasad-hold";

// ═══════════════ أفعال التسكين وتغيير البرنامج (PLACEMENT_RULES ق٢/ق٣/ق٧) ═══════════════
//
// ق٧: التسكين وتغيير البرنامج للمشرف العام/مدير الحلقة/المدير التقنيّ. القيود في الخادم.
// التسكين **بلا نقاط** (لا grantAuto). حرٌّ حتى أوّل جلسةٍ فعليّة، وبعدها يُسمَح ويُسجَّل (ق٦).

const PLACERS: readonly Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER, Role.TECH_ADMIN];

/** ق٧: حارس التسكين/تغيير البرنامج — يرمي إن لم يكن الفاعل من الثلاثة. */
export async function assertCanPlace(db: PrismaClient | Prisma.TransactionClient, actorId: string): Promise<void> {
  const a = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (!a || !a.roles.some((r) => PLACERS.includes(r))) {
    throw aerr("placeChangeProgramAuthorized");
  }
}

/** تحديد الموضع: الثلاثة لأيّ طالب، ومعلّم الحلقة لطالبٍ في حلقته لم يُحدَّد موضعه بعد. يُرجع: هل صلاحيّته كاملة؟ */
export async function assertCanPosition(db: PrismaClient | Prisma.TransactionClient, actorId: string, studentId: string): Promise<{ full: boolean }> {
  const a = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (a?.roles.some((r) => PLACERS.includes(r))) return { full: true };
  if (await canSetFirstPosition(db, actorId, studentId)) return { full: false };
  throw aerr("placeChangeProgramAuthorized");
}

/** ق٢: تسكين القاعدة — الدروس قبل الحاليّ COMPLETED بمصدر PLACEMENT (بلا نقاط). */
export async function placeQaidahLessons(
  args: { actorId: string; studentId: string; currentLessonId: string },
  db: PrismaClient = prisma,
): Promise<{ placedBefore: number }> {
  await assertCanPosition(db, args.actorId, args.studentId);
  const programId = await activeProgramId(db, args.studentId);
  const cur = programId ? await db.program.findUnique({ where: { id: programId }, select: { key: true } }) : null;
  if (cur?.key !== ProgramKey.QAIDAH_MADANIYYAH) throw verr("qaidahPlacementForQaidahStudents");

  const prog = await db.program.findUnique({ where: { key: ProgramKey.QAIDAH_MADANIYYAH }, select: { id: true } });
  if (!prog) throw verr("qaidahProgramNotSeeded");
  const lessons = await db.stage.findMany({
    where: { programId: prog.id, kind: StageKind.LESSON },
    orderBy: { ordinal: "asc" },
    select: { id: true },
  });
  const idx = lessons.findIndex((l) => l.id === args.currentLessonId);
  if (idx < 0) throw verr("lessonNotInQaidah");
  const before = lessons.slice(0, idx);

  return db.$transaction(async (tx) => {
    for (const l of before) {
      // مصدر PLACEMENT يُوسَم عند الإنشاء فقط — فلا يُعاد وسمُ إتقانٍ فعليٍّ سابقٍ (source=null) تسكينًا.
      await tx.stageProgress.upsert({
        where: { studentId_stageId: { studentId: args.studentId, stageId: l.id } },
        update: { state: ProgressState.COMPLETED, completedAt: new Date() },
        create: {
          studentId: args.studentId, stageId: l.id,
          state: ProgressState.COMPLETED, startedAt: new Date(), completedAt: new Date(),
          source: PlacementSource.PLACEMENT,
        },
      });
    }
    const hadSession = await tx.qaidahDailyEval.findFirst({ where: { studentId: args.studentId }, select: { id: true } });
    await emitEvent(tx, {
      type: "QAIDAH_PLACED", subjectType: "Student", subjectId: args.studentId, actorId: args.actorId,
      payload: { currentLessonId: args.currentLessonId, placedBefore: before.length, afterFirstSession: !!hadSession },
    });
    return { placedBefore: before.length };
  });
}

export interface OutOfOrderRange { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number }

/** ق٣: تسكين مراقي — موضع الوصول (سورة:آية) + نطاقات المحفوظ خارج الترتيب (بلا نقاط). */
export async function placeMaraqi(
  args: { actorId: string; studentId: string; reachedSurah?: number | null; reachedAyah?: number | null; outOfOrder?: OutOfOrderRange[] },
  db: PrismaClient = prisma,
): Promise<{ ok: true }> {
  const { full } = await assertCanPosition(db, args.actorId, args.studentId);
  if (!full) await assertHifzOpen(args.studentId, db); // الحكم ١٠: المعلّم لا يتجاوز الإيقاف بالتسكين
  const programId = await activeProgramId(db, args.studentId);
  const cur = programId ? await db.program.findUnique({ where: { id: programId }, select: { key: true } }) : null;
  if (cur?.key !== ProgramKey.MARAQI) throw verr("maraqiPlacementForMaraqiStudents");

  const ooo = (args.outOfOrder ?? []) as unknown as Prisma.InputJsonValue;
  return db.$transaction(async (tx) => {
    await tx.maraqiPlacement.upsert({
      where: { studentId: args.studentId },
      update: { reachedSurah: args.reachedSurah ?? null, reachedAyah: args.reachedAyah ?? null, outOfOrder: ooo },
      create: { studentId: args.studentId, reachedSurah: args.reachedSurah ?? null, reachedAyah: args.reachedAyah ?? null, outOfOrder: ooo },
    });

    // تعيينٌ تلقائيّ: إن كان الطالب في مراقي وبلا مسار، يُعيَّن المقترح فوراً.
    const hasTrack = await tx.trackAssignment.findFirst({ where: { studentId: args.studentId, endedAt: null }, select: { id: true } });
    if (!hasTrack) {
      const suggestion = await suggestTrackForStudent(args.studentId, tx); // tx لا db: ليرى الموضع المحفوظ للتوّ
      if (suggestion.suggestedTrackId) {
        await assignMaraqiTrackInTx(tx, { studentId: args.studentId, trackId: suggestion.suggestedTrackId, source: "AUTO_FROM_FRONTIER", actorId: args.actorId });
      }
    }

    const hadSession = await tx.dailySession.findFirst({ where: { studentId: args.studentId }, select: { id: true } });
    await emitEvent(tx, {
      type: "MARAQI_PLACED", subjectType: "Student", subjectId: args.studentId, actorId: args.actorId,
      payload: { reachedSurah: args.reachedSurah ?? null, outOfOrder: (args.outOfOrder ?? []).length, afterFirstSession: !!hadSession },
    });
    return { ok: true };
  });
}

export interface ProgramSettingsView {
  program: { id: string; key: ProgramKey; nameAr: string; nextProgramId: string | null; defaultTrackForIncomingId: string | null };
  programs: { id: string; key: ProgramKey; nameAr: string }[];
  tracks: { id: string; nameAr: string }[];
}

/** ق٤/ق٥: إعدادات البرنامج الحاليّة + خيارات البرامج ومسارات البرنامج التالي (لملء النموذج). */
export async function getProgramSettings(actorId: string, programKey: ProgramKey, db: PrismaClient = prisma): Promise<ProgramSettingsView> {
  await assertCanPlace(db, actorId);
  const program = await db.program.findUnique({
    where: { key: programKey },
    select: { id: true, key: true, nameAr: true, nextProgramId: true, defaultTrackForIncomingId: true },
  });
  if (!program) throw verr("programNotSeeded");
  const programs = await db.program.findMany({ select: { id: true, key: true, nameAr: true }, orderBy: { key: "asc" } });
  const tracks = program.nextProgramId
    ? await db.track.findMany({ where: { programId: program.nextProgramId, isActive: true }, select: { id: true, nameAr: true }, orderBy: { ordinal: "asc" } })
    : [];
  return { program, programs, tracks };
}

/** ق٤/ق٥: إعدادات انتقال البرنامج (البرنامج التالي + المسار الافتراضيّ للمنتقلين). */
export async function setProgramTransition(
  args: { actorId: string; programKey: ProgramKey; nextProgramId?: string | null; defaultTrackForIncomingId?: string | null },
  db: PrismaClient = prisma,
): Promise<void> {
  await assertCanPlace(db, args.actorId);
  await db.program.update({
    where: { key: args.programKey },
    data: { nextProgramId: args.nextProgramId ?? null, defaultTrackForIncomingId: args.defaultTrackForIncomingId ?? null },
  });
}

/** ق١: البرنامج الافتراضيّ للحلقة (للمنضمّ الجديد). لا يمسّ برامج القيود القائمة. */
export async function setCircleDefaultProgram(
  args: { actorId: string; circleId: string; programId: string },
  db: PrismaClient = prisma,
): Promise<void> {
  await assertCanPlace(db, args.actorId);
  const p = await db.program.findUnique({ where: { id: args.programId }, select: { id: true } });
  if (!p) throw verr("programNotFoundGeneric");
  await db.circle.update({ where: { id: args.circleId }, data: { programId: args.programId } });
}

// ═══════════════ دوال داخليّة (بلا قيد صلاحيّة — للاستخدام من إضافة الطالب) ═══════════════

/** قائمة دروس القاعدة المدنيّة (للنموذج — بلا قيد صلاحيّة). */
export async function getQaidahLessons(db: PrismaClient = prisma): Promise<{ id: string; nameAr: string; chapterName: string | null }[]> {
  const prog = await db.program.findUnique({ where: { key: ProgramKey.QAIDAH_MADANIYYAH }, select: { id: true } });
  if (!prog) return [];
  const rows = await db.stage.findMany({
    where: { programId: prog.id, kind: StageKind.LESSON },
    orderBy: { ordinal: "asc" },
    select: { id: true, nameAr: true, parent: { select: { nameAr: true } } },
  });
  return rows.map((r) => ({ id: r.id, nameAr: r.nameAr, chapterName: r.parent?.nameAr ?? null }));
}

/** تسكين مراقي داخليّ — يُنشئ أو يُحدِّث الموضع ويُسند المسار تلقائيًّا. */
export async function placeMaraqiInternal(
  args: { actorId: string; studentId: string; reachedSurah: number; reachedAyah: number },
  db: PrismaClient = prisma,
): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.maraqiPlacement.upsert({
      where: { studentId: args.studentId },
      update: { reachedSurah: args.reachedSurah, reachedAyah: args.reachedAyah, outOfOrder: [] },
      create: { studentId: args.studentId, reachedSurah: args.reachedSurah, reachedAyah: args.reachedAyah, outOfOrder: [] },
    });
    const hasTrack = await tx.trackAssignment.findFirst({ where: { studentId: args.studentId, endedAt: null }, select: { id: true } });
    if (!hasTrack) {
      const suggestion = await suggestTrackForStudent(args.studentId, tx);
      if (suggestion.suggestedTrackId) {
        await assignMaraqiTrackInTx(tx, { studentId: args.studentId, trackId: suggestion.suggestedTrackId, source: "AUTO_FROM_FRONTIER", actorId: args.actorId });
      }
    }
    await emitEvent(tx, { type: "MARAQI_PLACED", subjectType: "Student", subjectId: args.studentId, actorId: args.actorId, payload: { reachedSurah: args.reachedSurah, outOfOrder: 0, afterFirstSession: false } });
  });
}

/** تسكين القاعدة داخليّ — يُكمل الدروس السابقة بمصدر PLACEMENT. */
export async function placeQaidahInternal(
  args: { actorId: string; studentId: string; currentLessonId: string },
  db: PrismaClient = prisma,
): Promise<void> {
  const prog = await db.program.findUnique({ where: { key: ProgramKey.QAIDAH_MADANIYYAH }, select: { id: true } });
  if (!prog) return;
  const lessons = await db.stage.findMany({
    where: { programId: prog.id, kind: StageKind.LESSON },
    orderBy: { ordinal: "asc" },
    select: { id: true },
  });
  const idx = lessons.findIndex((l) => l.id === args.currentLessonId);
  if (idx < 0) return;
  const before = lessons.slice(0, idx);
  await db.$transaction(async (tx) => {
    for (const l of before) {
      await tx.stageProgress.upsert({
        where: { studentId_stageId: { studentId: args.studentId, stageId: l.id } },
        update: { state: ProgressState.COMPLETED, completedAt: new Date() },
        create: { studentId: args.studentId, stageId: l.id, state: ProgressState.COMPLETED, startedAt: new Date(), completedAt: new Date(), source: PlacementSource.PLACEMENT },
      });
    }
    await emitEvent(tx, { type: "QAIDAH_PLACED", subjectType: "Student", subjectId: args.studentId, actorId: args.actorId, payload: { currentLessonId: args.currentLessonId, placedBefore: before.length, afterFirstSession: false } });
  });
}

/** ق٧: تغيير برنامج الطالب يدويًّا — يُلغي أيّ انتقالٍ معلّق (ضابط ٤) ويسجّل التاريخ. */
export async function changeStudentProgram(
  args: { actorId: string; studentId: string; programId: string },
  db: PrismaClient = prisma,
): Promise<{ changed: boolean }> {
  await assertCanPlace(db, args.actorId);
  return db.$transaction(async (tx) => {
    const active = await tx.enrollment.findFirst({ where: { studentId: args.studentId, endedAt: null }, select: { id: true, programId: true } });
    if (!active) throw verr("noActiveEnrollmentForStudent");
    const target = await tx.program.findUnique({ where: { id: args.programId }, select: { key: true } });
    if (!target) throw verr("programNotFoundGeneric");

    await cancelPendingTransition(tx, args.studentId, args.actorId); // ضابط ٤
    if (active.programId === args.programId) return { changed: false };

    await tx.enrollment.update({ where: { id: active.id }, data: { programId: args.programId } });
    await closeProgramHistory(tx, args.studentId);
    await recordProgramEntry(tx, { studentId: args.studentId, programId: args.programId, reason: ProgramHistoryReason.CHANGE, actorId: args.actorId });
    const state = target.key === ProgramKey.MARAQI ? StudentState.IN_MARAQI
      : target.key === ProgramKey.QAIDAH_MADANIYYAH ? StudentState.IN_QAIDAH : null;
    if (state) await tx.student.update({ where: { id: args.studentId }, data: { state } });
    await emitEvent(tx, { type: "PROGRAM_CHANGED", subjectType: "Student", subjectId: args.studentId, actorId: args.actorId, payload: { programId: args.programId } });
    return { changed: true };
  });
}
