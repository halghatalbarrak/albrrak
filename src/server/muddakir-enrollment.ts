import {
  MuddakirDeliveryMode,
  MuddakirFaceState,
  MuddakirMode,
  MuddakirStaffRole,
  ProgramHistoryReason,
  ProgramKey,
  Role,
  Prisma,
  type PrismaClient,
} from "@prisma/client";

import { makkahDayDate } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import { computeAge } from "./age-policy";

import { resumeEnrollment, suspendEnrollment } from "./enrollment";
import { emitEvent } from "./events";
import { supervisedIds } from "./muddakir-scope";
import { hafizAndSupervisor, managersToTell, notify } from "./muddakir-notice";
import { activeStaffRoles, actsAsAdmin, canFollowHuffaz } from "./muddakir-staff";
import { verr, aerr } from "./errors";
import { closeProgramHistory, recordProgramEntry } from "./program-placement";
import { enrolledHafizIds, ensureMuddakirProfile, muddakirProgramId } from "./muddakir-profile";
import { getProgramSetting } from "./settings";

// ═══════════════ مُدَّكِر — الإلحاق والإسناد (المرحلة ٣) ═══════════════
//
// الإلحاق: Enrollment بـprogramId=مُدَّكِر بلا حلقة (البرنامج مستقلّ عن الحلقات، §١٧) + ملفٌّ
// افتراضيّ، idempotent. الإسناد: MuddakirSupervision بسقف maxHafizPerSupervisor من Setting،
// مفروضٌ في الخادم بقفلٍ متبادلٍ (advisory) آمنٍ من التسابق. إعادة الإسناد تُنهي السابق (لا حذف).

// ── الصلاحيّات (§٢) ──
// إدارة مُدَّكِر (إلحاق/إسناد): المدير فقط — SUPER_ADMIN أو CIRCLE_MANAGER. المشرف (ARIF) يرى
// حفّاظه للقراءة فقط. الحرّاس نقيّون (يأخذون أدوار المستخدم) ليُختبروا وتستدعيهما الصفحة/الإجراء.
const MANAGE_ROLES: readonly Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER];

export function canManageMuddakir(roles: readonly Role[]): boolean {
  return roles.some((r) => MANAGE_ROLES.includes(r));
}

/** يرمي إن لم يكن المستخدم مديرًا (لإلحاق/إسناد). */
export function assertCanManageMuddakir(roles: readonly Role[]): void {
  if (!canManageMuddakir(roles)) throw aerr("notAuthorizedManageMuddakir");
}

/** هل يرى المستخدم عرض مُدَّكِر؟ مديرٌ (كامل) أو مشرفٌ ARIF (حفّاظه للقراءة فقط). */
export function canViewMuddakir(roles: readonly Role[]): boolean {
  return canManageMuddakir(roles) || roles.includes(Role.ARIF);
}

export function assertCanViewMuddakir(roles: readonly Role[]): void {
  if (!canViewMuddakir(roles)) throw aerr("notAuthorizedViewMuddakir");
}

// ── الإلحاق ──

export interface EnrollMuddakirArgs {
  studentId: string;
  actorId: string;
  deliveryMode?: MuddakirDeliveryMode; // يحدّده المدير؛ الافتراضيّ IN_PERSON
  track?: number; // ١|٢|٣ أوجه/يوم؛ إن أُهمل يُحسَب من Setting
  supervisorId?: string; // يُسند فور الإلحاق إن مُرِّر
}

export interface EnrollMuddakirResult {
  enrollmentId: string;
  alreadyEnrolled: boolean;
}

/**
 * يُلحق حافظًا ببرنامج مُدَّكِر: ينهي قيده النشط (إن كان ببرنامجٍ آخر) ويُنشئ قيدًا جديدًا
 * بـprogramId=مُدَّكِر وبلا حلقة، ويضمن ملفَّه الافتراضيّ. idempotent: إن كان ملتحقًا فعلًا
 * لا يكرّر قيدًا ولا ملفًّا.
 */
export async function enrollInMuddakir(
  args: EnrollMuddakirArgs,
  db: PrismaClient = prisma,
): Promise<EnrollMuddakirResult> {
  const student = await db.student.findUnique({
    where: { id: args.studentId },
    select: { id: true, user: { select: { birthDate: true } } },
  });
  if (!student) throw verr("hafizNotFound");

  // م٤: مُدَّكِر لمن عمره ١٣ فأكثر
  const bd = student.user.birthDate;
  if (bd && computeAge(bd, new Date()) < 13) {
    throw verr("notYetThirteen");
  }

  const programId = await muddakirProgramId(db);

  const result = await db.$transaction(async (tx) => {
    const active = await tx.enrollment.findFirst({
      where: { studentId: args.studentId, endedAt: null },
      select: { id: true, programId: true },
    });

    // ملتحقٌ بمُدَّكِر فعلًا ⟵ idempotent: اضمن الملفّ فقط، بلا قيدٍ جديد.
    if (active?.programId === programId) {
      await ensureMuddakirProfile(tx, args.studentId);
      if (args.deliveryMode) {
        await tx.muddakirProfile.update({ where: { studentId: args.studentId }, data: { deliveryMode: args.deliveryMode } });
      }
      return { enrollmentId: active.id, alreadyEnrolled: true };
    }

    if (active) {
      await tx.enrollment.update({ where: { id: active.id }, data: { endedAt: new Date() } });
      await closeProgramHistory(tx, args.studentId);
    }
    const created = await tx.enrollment.create({
      data: { studentId: args.studentId, circleId: null, programId },
    });
    await ensureMuddakirProfile(tx, args.studentId);
    if (args.deliveryMode) {
      await tx.muddakirProfile.update({ where: { studentId: args.studentId }, data: { deliveryMode: args.deliveryMode } });
    }
    await recordProgramEntry(tx, {
      studentId: args.studentId,
      programId,
      reason: active ? ProgramHistoryReason.CHANGE : ProgramHistoryReason.ASSIGNMENT,
      actorId: args.actorId,
    });
    await emitEvent(tx, {
      type: "MUDDAKIR_ENROLLED",
      subjectType: "Student",
      subjectId: args.studentId,
      actorId: args.actorId,
      payload: { enrollmentId: created.id },
    });
    return { enrollmentId: created.id, alreadyEnrolled: false };
  });

  // تطبيق المسار المختار (بعد commit المعاملة).
  if (args.track && [1, 2, 3].includes(args.track)) {
    await db.muddakirProfile.update({ where: { studentId: args.studentId }, data: { track: args.track } });
  }
  // إسناد المشرف فور الإلحاق إن طُلب.
  if (args.supervisorId) {
    await assignSupervisor({ studentId: args.studentId, supervisorId: args.supervisorId, actorId: args.actorId }, db);
  }

  return result;
}

// ── الإسناد للمشرف ──

const MAX_HAFIZ_KEY = "maxHafizPerSupervisor";
const DEFAULT_MAX_HAFIZ = 4;

/** سقف الحفّاظ للمشرف من Setting (افتراضيّ ٤) — لا قيمة مكتوبة في المنطق. */
async function maxHafizPerSupervisor(programId: string, db: PrismaClient | Prisma.TransactionClient): Promise<number> {
  const v = await getProgramSetting(programId, MAX_HAFIZ_KEY, db as PrismaClient);
  return typeof v === "number" && v > 0 ? v : DEFAULT_MAX_HAFIZ;
}

/** الإداريّ ينقل بلا اعتماد من مشرفٍ إلى آخر. ومن لا مشرف له فإسناده الأوّل بطلب، كالإلحاق. */
export const hasSupervisor = async (studentId: string, db: PrismaClient = prisma): Promise<boolean> =>
  (await db.muddakirSupervision.count({ where: { studentId, endedAt: null } })) > 0;

/**
 * يُسند حافظًا لمشرفٍ (ARIF) في MuddakirSupervision، بسقف maxHafizPerSupervisor مفروضٍ **في الخادم
 * داخل معاملة آمنة من التسابق**: قفلٌ متبادلٌ (pg_advisory_xact_lock) على المشرف يُسلسِل الطلبات
 * المتزامنة، فطلبان على مشرفٍ عنده ٣ لا يتجاوزان ٤. إعادة الإسناد تُنهي الإسناد السابق للحافظ
 * (endedAt) ولا تحذفه.
 */
export async function assignSupervisor(
  args: { studentId: string; supervisorId: string; actorId: string },
  db: PrismaClient = prisma,
): Promise<{ supervisionId: string }> {
  const supervisor = await db.user.findUnique({ where: { id: args.supervisorId }, select: { id: true } });
  if (!supervisor || !(await canFollowHuffaz(db, args.supervisorId))) {
    throw verr("supervisorMustBeArifOrStaff");
  }
  const profile = await db.muddakirProfile.findUnique({ where: { studentId: args.studentId }, select: { studentId: true } });
  if (!profile) throw verr("hafizNotEnrolledInMuddakir");
  if ((await hafizAndSupervisor(db, args.studentId)).hafiz.includes(args.supervisorId)) throw verr("depHimself"); // لا يسمّع الحافظ لنفسه
  const programId = await muddakirProgramId(db);
  // الإداريّ يتابع من أُسند إليه، ولا يُحسب عليه حدّ المشرف (§٢٢).
  const [byAdmin, toAdmin, limit] = await Promise.all([actsAsAdmin(db, args.actorId), activeStaffRoles(db, args.supervisorId).then((r) => r.includes(MuddakirStaffRole.ADMIN)), maxHafizPerSupervisor(programId, db)]);
  const max = toAdmin ? Infinity : limit;

  return db.$transaction(async (tx) => {
    // قفلٌ متبادلٌ على المشرف: يُسلسِل كلّ إسنادٍ له فيُفرَض السقف بلا تسابق.
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${args.supervisorId})::bigint)`);

    // احفظ المشرف السابق قبل الإنهاء (للتحقّق من كونه نقلاً وتسجيله في AuditLog).
    const prevSup = await tx.muddakirSupervision.findFirst({
      where: { studentId: args.studentId, endedAt: null },
      select: { supervisorId: true },
    });

    // إعادة الإسناد: أنهِ أي إسنادٍ نشطٍ سابقٍ للحافظ (لا حذف) — ويحفظ قيد «نشطٌ واحدٌ لكلّ حافظ».
    await tx.muddakirSupervision.updateMany({
      where: { studentId: args.studentId, endedAt: null },
      data: { endedAt: new Date() },
    });

    // حمل المشرف الهدف الآن (بعد إنهاء السابق للحافظ، فلا يُحسب مرّتين).
    const load = await tx.muddakirSupervision.count({ where: { supervisorId: args.supervisorId, endedAt: null } });
    if (load >= max) throw verr("supervisorAtMaxCapacity");

    const created = await tx.muddakirSupervision.create({
      data: { studentId: args.studentId, supervisorId: args.supervisorId },
      select: { id: true },
    });
    await emitEvent(tx, {
      type: "MUDDAKIR_SUPERVISOR_ASSIGNED",
      subjectType: "Student",
      subjectId: args.studentId,
      actorId: args.actorId,
      payload: { supervisorId: args.supervisorId },
    });
    // سجِّل في AuditLog إن كان نقلاً (كان ثمّة مشرفٌ سابق مختلف).
    if (prevSup && prevSup.supervisorId !== args.supervisorId) {
      await tx.auditLog.create({
        data: {
          action: "TRANSFER",
          entity: "MuddakirSupervision",
          entityId: args.studentId,
          actorId: args.actorId,
          label: `${prevSup.supervisorId} → ${args.supervisorId}`,
        },
      });
      if (byAdmin) await notify(tx, await managersToTell(tx), "HAFIZ_MOVED", args.studentId, { byId: args.actorId, fromId: prevSup.supervisorId, toId: args.supervisorId });
    }
    return { supervisionId: created.id };
  });
}

// ── قراءات الشاشة ──

export interface HafizRow {
  studentId: string;
  name: string;
  stage: number; // رقم المرحلة المشتقّة (من currentStageId)
  supervisorId: string | null;
  supervisorName: string | null;
  deliveryMode: MuddakirDeliveryMode;
  track: number; // ١ | ٢ | ٣ أوجه/يوم
  /** المقرَّر له من الغد. */
  pendingTrack: number | null;
  mode: MuddakirMode;
  tilawaEnabled: boolean;
  /** أوجه محفوظه من ٦٠٤. */
  memorized: number;
  /** معلّقٌ مؤقّتاً: منذ متى ولماذا. */
  paused: { since: string; reason: string | null } | null;
}

// جداول مُدَّكِر بلا FK (نصّيّة)، فتُجلب الأسماء باستعلاماتٍ منفصلة بالمعرّفات.
async function namesByStudentId(db: PrismaClient, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await db.student.findMany({ where: { id: { in: ids } }, select: { id: true, user: { select: { nameAsInId: true } } } });
  return new Map(rows.map((r) => [r.id, r.user.nameAsInId]));
}
async function namesByUserId(db: PrismaClient, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, nameAsInId: true } });
  return new Map(rows.map((r) => [r.id, r.nameAsInId]));
}

async function hafizRows(db: PrismaClient, ids: string[]): Promise<HafizRow[]> {
  if (!ids.length) return [];
  const today = makkahDayDate(new Date());
  const mine = { studentId: { in: ids } };
  const [profiles, sups, names, faces, paused] = await Promise.all([
    db.muddakirProfile.findMany({ where: mine, select: { studentId: true, currentStageId: true, deliveryMode: true, track: true, pendingTrack: true, effectiveFrom: true, mode: true, tilawaEnabled: true } }),
    db.muddakirSupervision.findMany({ where: { ...mine, endedAt: null }, select: { studentId: true, supervisorId: true } }),
    namesByStudentId(db, ids),
    db.muddakirFace.groupBy({ by: ["studentId"], where: { ...mine, state: { not: MuddakirFaceState.NEW } }, _count: { _all: true } }),
    db.enrollment.findMany({ where: { ...mine, endedAt: null, suspendedAt: { not: null }, program: { key: ProgramKey.MUDDAKIR } }, select: { studentId: true, suspendedAt: true, suspendedReason: true } }),
  ]);
  const supervisorOf = new Map(sups.map((s) => [s.studentId, s.supervisorId]));
  const supNames = await namesByUserId(db, [...new Set(sups.map((s) => s.supervisorId))]);
  const facesOf = new Map(faces.map((f) => [f.studentId, f._count._all]));
  const pausedOf = new Map(paused.map((e) => [e.studentId, { since: e.suspendedAt!.toISOString(), reason: e.suspendedReason || null }]));
  return profiles
    .map(({ currentStageId, effectiveFrom, ...p }) => {
      const due = p.pendingTrack !== null && !!effectiveFrom && effectiveFrom.toISOString().slice(0, 10) <= today; // حلّ ولم يفتح الحافظ صفحته بعد
      const supervisorId = supervisorOf.get(p.studentId) ?? null;
      return {
        ...p, ...(due ? { track: p.pendingTrack!, pendingTrack: null } : {}),
        name: names.get(p.studentId) ?? "—",
        stage: Number(currentStageId ?? "1") || 1,
        supervisorId,
        supervisorName: supervisorId ? (supNames.get(supervisorId) ?? "—") : null,
        memorized: facesOf.get(p.studentId) ?? 0,
        paused: pausedOf.get(p.studentId) ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

/** قائمة الحفّاظ كلّهم، ومنهم المعلّقون. */
export const listMuddakirHafiz = async (db: PrismaClient = prisma): Promise<HafizRow[]> => hafizRows(db, [...(await enrolledHafizIds(db))]);

/** المسارات المتاحة عند الإلحاق (أوجه/يوم) من إعداد البرنامج. */
export async function enrollTracks(db: PrismaClient = prisma): Promise<number[]> {
  const v = await getProgramSetting(await muddakirProgramId(db), "tracks", db);
  const tracks = Array.isArray(v) ? v.filter((x): x is number => x === 1 || x === 2 || x === 3) : [];
  return tracks.length ? [...new Set(tracks)].sort() : [1, 2, 3];
}

const PAUSE_REASON_MAX = 200;

/** تعليقٌ مؤقّت: يخرج الحافظ من التوزيع والتحضير والترتيب وتُحسب أيّامه عذراً، وسجلّه ومشرفه باقيان. */
export async function pauseHafiz(args: { actorId: string; studentId: string; reason: unknown }, db: PrismaClient = prisma): Promise<void> {
  const reason = typeof args.reason === "string" ? args.reason.trim() : "";
  if (reason.length > PAUSE_REASON_MAX) throw verr("suspendReasonTooLong");
  if (!(await enrolledHafizIds(db)).has(args.studentId)) throw verr("hafizNotEnrolledInMuddakir");
  await suspendEnrollment(args.actorId, args.studentId, reason, null, db);
}

/** «إرجاع» المعلّق كما كان. */
export async function returnHafiz(args: { actorId: string; studentId: string }, db: PrismaClient = prisma): Promise<void> {
  if (!(await enrolledHafizIds(db)).has(args.studentId)) throw verr("hafizNotEnrolledInMuddakir");
  await resumeEnrollment(args.actorId, args.studentId, db);
}

/** تبديل حالة مُعين التسميع لحافظٍ واحد. */
export async function setHafizTilawa(
  { studentId, tilawaEnabled, db = prisma }: { studentId: string; tilawaEnabled: boolean; db?: PrismaClient },
): Promise<void> {
  await db.muddakirProfile.update({ where: { studentId }, data: { tilawaEnabled } });
}

export interface SupervisorRow {
  id: string;
  name: string;
  load: number;
  max: number;
  full: boolean;
  /** إداريٌّ يتابع حفّاظاً بلا حدّ. */
  admin?: true;
}

/** من يُسند إليه أو ينوب: المشرفون، ثمّ الإداريّون بلا حدّ. */
export async function listFollowers(db: PrismaClient = prisma): Promise<SupervisorRow[]> {
  const supervisors = await listSupervisorsWithLoad(db);
  const staff = await db.muddakirStaff.findMany({ where: { role: MuddakirStaffRole.ADMIN, endedAt: null }, select: { userId: true } });
  const users = await db.user.findMany({ where: { id: { in: staff.map((x) => x.userId) }, isActive: true }, select: { id: true, nameAsInId: true }, orderBy: { nameAsInId: "asc" } });
  const held = await db.muddakirSupervision.findMany({ where: { endedAt: null, supervisorId: { in: users.map((u) => u.id) } }, select: { supervisorId: true } });
  return [
    ...supervisors.filter((x) => !users.some((u) => u.id === x.id)),
    ...users.map((u) => ({ id: u.id, name: u.nameAsInId, load: held.filter((h) => h.supervisorId === u.id).length, max: 0, full: false, admin: true as const })),
  ];
}

/** المشرفون (ARIF أو مشرفو مدّكر المُسنَدون) مع حِمل كلٍّ والسقف — لاختيار المشرف في الشاشة. */
export async function listSupervisorsWithLoad(db: PrismaClient = prisma): Promise<SupervisorRow[]> {
  const programId = await muddakirProgramId(db);
  const max = await maxHafizPerSupervisor(programId, db);
  const arifs = await db.user.findMany({ where: { roles: { has: Role.ARIF }, isActive: true }, select: { id: true, nameAsInId: true } });
  // مشرفو مدّكر الخاصّون (SUPERVISOR) — نشطون، ممّن ليسوا ARIF أصلاً.
  const staff = await db.muddakirStaff.findMany({ where: { role: MuddakirStaffRole.SUPERVISOR, endedAt: null }, select: { userId: true } });
  const staffIds = [...new Set(staff.map((s) => s.userId))].filter((id) => !arifs.some((a) => a.id === id));
  const staffUsers = staffIds.length ? await db.user.findMany({ where: { id: { in: staffIds }, isActive: true }, select: { id: true, nameAsInId: true } }) : [];
  const supervisors = [...arifs, ...staffUsers];
  const counts = await db.muddakirSupervision.groupBy({
    by: ["supervisorId"],
    where: { endedAt: null, supervisorId: { in: supervisors.map((s) => s.id) } },
    _count: { _all: true },
  });
  const loadBy = new Map(counts.map((c) => [c.supervisorId, c._count._all]));
  return supervisors
    .map((s) => {
      const load = loadBy.get(s.id) ?? 0;
      return { id: s.id, name: s.nameAsInId, load, max, full: load >= max };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

/** حفّاظ مشرفٍ معيّن، ومن ينوب عنهم اليوم (للقراءة فقط في عرض المشرف). */
export async function listHafizForSupervisor(supervisorId: string, db: PrismaClient = prisma): Promise<HafizRow[]> {
  const [ids, enrolled] = await Promise.all([supervisedIds(db, supervisorId), enrolledHafizIds(db)]);
  return hafizRows(db, ids.filter((id) => enrolled.has(id)));
}

/** يغيّر وضع الحافظ (ACTIVE ↔ REVIEW_ONLY) — صلاحيّة الإدارة. */
export async function setHafizMode(args: { studentId: string; mode: MuddakirMode }, db: PrismaClient = prisma): Promise<void> {
  const profile = await db.muddakirProfile.findUnique({ where: { studentId: args.studentId }, select: { studentId: true } });
  if (!profile) throw verr("hafizNotEnrolledInMuddakir");
  await db.muddakirProfile.update({ where: { studentId: args.studentId }, data: { mode: args.mode } });
}
