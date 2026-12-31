import { MuddakirFaceState, MuddakirStaffRole, Role, type Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { requireAuth, type Actor } from "./auth";
import { emitEvent } from "./events";
import { verr, aerr } from "./errors";
import { enrolledHafizIds } from "./muddakir-profile";

// ═══════════════ أدوار مدّكر المُحصَّرة وصلاحيّاتها (§٢، و١) ═══════════════
//
// الأدوار (MANAGER/ADMIN/SUPERVISOR/EXAMINER) إسنادٌ خاصٌّ بمدّكر (MuddakirStaff)، لا دورٌ عامٌّ في
// Role — فلا تفتح شيئاً في مراقي أو بقيّة المنصّة. سارّي المشرف/المختبِر يقبلان الدورَ العامّ القائم
// (ARIF/RECITER) أو دور مدّكر الخاصّ. مدير المنصّة (SUPER_ADMIN/CIRCLE_MANAGER) فوق الجميع.

type Db = PrismaClient | Prisma.TransactionClient;

/** أدوار منصّةٍ تُعادل إدارة مدّكر الكاملة (فوق مدير البرنامج). */
export const PLATFORM_MANAGE_ROLES: readonly Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER];
const isPlatformManager = (roles: readonly Role[]): boolean => roles.some((r) => PLATFORM_MANAGE_ROLES.includes(r));

// ── حصر وظائف مدّكر (قرار مدير المنصّة): من يحمل وظيفةً في مدّكر لا يحمل غيرها ──
// لا دورَ عامّاً في المنصّة، ولا وظيفة مدّكرٍ ثانية. وظيفةٌ واحدةٌ فقط. (الحافظ ليس طاقماً فلا تمسّه.)

/** الأدوار التي هي وظائف. وليّ الأمر والطالب صفتا مستفيدٍ لا وظيفة، فلا يمسّهما الحصر. */
export const jobRoles = <R extends string>(roles: readonly R[]): R[] => roles.filter((r) => r !== "GUARDIAN" && r !== "STUDENT");

/**
 * يتحقّق من الحصر على الحالة النهائيّة: إن كانت هناك وظيفة مدّكرٍ واحدةٌ على الأقلّ فيجب ألّا يصحبها
 * دورٌ عامّ، وألّا تتجاوز الوظائف واحدة. (لا قيدَ على من لا وظيفة مدّكرٍ له — حافظٌ أو كادرٌ عامّ.)
 * استثناء واحد مُصرَّح به: معلّم (TEACHER) مع مدير برنامج مدّكر (MANAGER) — صلاحيّاتٌ منفصلة.
 */
export function assertMuddakirExclusivity(allRoles: readonly string[], staff: readonly string[]): void {
  const roles = jobRoles(allRoles);
  if (staff.length === 0) return;
  if (staff.length > 1) throw verr("muddakirSingleFunction");
  if (roles.length === 0) return;
  // الاستثناء المُصرَّح به: معلّم فقط + مدير مدّكر فقط
  if (roles.length === 1 && roles[0] === "TEACHER" && staff.length === 1 && staff[0] === "MANAGER") return;
  throw verr("muddakirSingleFunction");
}

/** أدوار مدّكر النشطة لمستخدم (endedAt = null). */
export async function activeStaffRoles(db: Db, userId: string): Promise<MuddakirStaffRole[]> {
  const rows = await db.muddakirStaff.findMany({ where: { userId, endedAt: null }, select: { role: true } });
  return [...new Set(rows.map((r) => r.role))];
}

/** مديرو البرنامج النشطون. */
export async function managerIds(db: Db): Promise<string[]> {
  const rows = await db.muddakirStaff.findMany({ where: { role: MuddakirStaffRole.MANAGER, endedAt: null }, select: { userId: true } });
  const live = await db.user.findMany({ where: { id: { in: rows.map((r) => r.userId) }, isActive: true, deletedAt: null }, select: { id: true } });
  return live.map((u) => u.id);
}

export interface MuddakirCaps {
  manage: boolean;   // مدير المنصّة أو مدير البرنامج — إدارةٌ كاملة
  admin: boolean;    // الإداريّ — يطّلع، وإجراءاته بطلب، إلّا النقل والإنابة (§٢٢)
  move: boolean;     // نقل الحفّاظ والإنابة بلا اعتماد: المدير والإداريّ
  meet: boolean;     // يفتح شاشة اللقاء لحفّاظه: المشرف، والإداريّ لمن أُسند إليه
  supervise: boolean; // يملك سارّي المشرف (ARIF أو SUPERVISOR الخاصّ أو مدير)
  examine: boolean;  // يملك سارّي المختبِر (RECITER أو EXAMINER الخاصّ أو مدير)
  view: boolean;     // يرى إدارة مدّكر (أيٌّ ممّا سبق)
  staffRoles: MuddakirStaffRole[];
}

/** صلاحيّات مدّكر لفاعلٍ (دورُه العامّ + إسناد مدّكر). */
export async function muddakirCaps(db: Db, actor: { id: string; roles: Role[] }): Promise<MuddakirCaps> {
  const staff = await activeStaffRoles(db, actor.id);
  const manage = isPlatformManager(actor.roles) || staff.includes(MuddakirStaffRole.MANAGER);
  const admin = staff.includes(MuddakirStaffRole.ADMIN);
  const supervise = manage || actor.roles.includes(Role.ARIF) || staff.includes(MuddakirStaffRole.SUPERVISOR);
  const examine = manage || actor.roles.includes(Role.RECITER) || staff.includes(MuddakirStaffRole.EXAMINER);
  return { manage, admin, move: manage || admin, meet: supervise || admin, supervise, examine, view: manage || admin || supervise || examine, staffRoles: staff };
}

const capsForUser = async (db: Db, userId: string): Promise<MuddakirCaps> => {
  const u = await db.user.findUnique({ where: { id: userId }, select: { roles: true } });
  if (!u) throw aerr("userNotFound");
  return muddakirCaps(db, { id: userId, roles: u.roles });
};

/** هل يملك المستخدم سارّي المشرف في مدّكر (ARIF أو SUPERVISOR الخاصّ)؟ */
export async function isSupervisorCapable(db: Db, userId: string): Promise<boolean> {
  return (await capsForUser(db, userId)).supervise;
}
/** يعمل إداريّاً لا مديراً: ما يفعله بلا اعتمادٍ يُعلم به المدير. */
export async function actsAsAdmin(db: Db, userId: string): Promise<boolean> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { roles: true } });
  if (!user) return false;
  const caps = await muddakirCaps(db, { id: userId, roles: user.roles });
  return caps.admin && !caps.manage;
}
/** من يُسند إليه الحفّاظ وينوب عن المشرف: المشرف، والإداريّ بلا دور مشرف (§٢٢). */
export const canFollowHuffaz = async (db: Db, userId: string): Promise<boolean> => (await capsForUser(db, userId)).meet;
/** هل يملك المستخدم سارّي المختبِر في مدّكر (RECITER أو EXAMINER الخاصّ)؟ */
export async function isExaminerCapable(db: Db, userId: string): Promise<boolean> {
  return (await capsForUser(db, userId)).examine;
}

// ── التعيين والإنهاء (append-only، لا حذف) ──

/** «يُسجَّل كل تغيير» (§٦): سطرٌ في سجلّ التدقيق لكلّ إسنادٍ وإنهاء. */
const logStaff = (db: PrismaClient, a: { actorUserId: string; targetUserId: string; role: MuddakirStaffRole }, sign: string) =>
  db.auditLog.create({ data: { action: "UPDATE", entity: "User", entityId: a.targetUserId, actorId: a.actorUserId, label: `MUDDAKIR ${sign}${a.role}` } });

/**
 * يُسند دور مدّكرٍ لمستخدم (§٢): MANAGER لا يُسنده إلا مدير المنصّة؛ وبقيّة الأدوار يُسندها مديرُ
 * المنصّة أو مدير البرنامج. idempotent: إسنادٌ نشطٌ بالدور نفسه لا يُكرَّر. يُسجَّل المُعيِّن.
 */
export async function assignStaff(args: { actorUserId: string; targetUserId: string; role: MuddakirStaffRole }, db: PrismaClient = prisma): Promise<{ id: string; already: boolean }> {
  const actor = await db.user.findUnique({ where: { id: args.actorUserId }, select: { roles: true } });
  if (!actor) throw aerr("userNotFound");
  const platformManager = isPlatformManager(actor.roles);
  if (args.role === MuddakirStaffRole.MANAGER) {
    if (!platformManager) throw aerr("assignManagerPlatformOnly");
  } else {
    const caps = await muddakirCaps(db, { id: args.actorUserId, roles: actor.roles });
    if (!caps.manage) throw aerr("assignByManager");
  }
  const target = await db.user.findUnique({ where: { id: args.targetUserId }, select: { id: true, roles: true } });
  if (!target) throw verr("targetUserNotFound");
  const existing = await db.muddakirStaff.findFirst({ where: { userId: args.targetUserId, role: args.role, endedAt: null }, select: { id: true } });
  if (existing) return { id: existing.id, already: true };
  // حصر الوظائف: الهدف بلا دورٍ عامّ، وبلا وظيفةٍ أخرى (بعد الإضافة وظيفةٌ واحدة). يُفرَض هنا فيشمل
  // التعيين المباشر واعتماد طلب SET_STAFF معاً (executeRequest يستدعي assignStaff).
  const currentStaff = await activeStaffRoles(db, args.targetUserId);
  assertMuddakirExclusivity(target.roles, [...new Set([...currentStaff, args.role])]);
  const created = await db.muddakirStaff.create({ data: { userId: args.targetUserId, role: args.role, assignedBy: args.actorUserId }, select: { id: true } });
  await logStaff(db, args, "+");
  await emitEvent(db, { type: "MUDDAKIR_STAFF_ASSIGNED", subjectType: "User", subjectId: args.targetUserId, actorId: args.actorUserId, payload: { role: args.role } });
  return { id: created.id, already: false };
}

/** يُنهي إسناد دورٍ (بلا حذف). صلاحيّةٌ كالتعيين. */
export async function endStaff(args: { actorUserId: string; targetUserId: string; role: MuddakirStaffRole }, db: PrismaClient = prisma): Promise<{ ended: number }> {
  const actor = await db.user.findUnique({ where: { id: args.actorUserId }, select: { roles: true } });
  if (!actor) throw aerr("userNotFound");
  const platformManager = isPlatformManager(actor.roles);
  if (args.role === MuddakirStaffRole.MANAGER) {
    if (!platformManager) throw aerr("endManagerPlatformOnly");
  } else {
    const caps = await muddakirCaps(db, { id: args.actorUserId, roles: actor.roles });
    if (!caps.manage) throw aerr("endByManager");
  }
  const r = await db.muddakirStaff.updateMany({ where: { userId: args.targetUserId, role: args.role, endedAt: null }, data: { endedAt: new Date() } });
  if (r.count) await logStaff(db, args, "−");
  if (r.count) await emitEvent(db, { type: "MUDDAKIR_STAFF_ENDED", subjectType: "User", subjectId: args.targetUserId, actorId: args.actorUserId, payload: { role: args.role } });
  return { ended: r.count };
}

export interface StaffRow { userId: string; name: string; role: MuddakirStaffRole }

/** إسنادات مدّكر النشطة (لشاشة المدير). */
export async function listStaff(db: PrismaClient = prisma): Promise<StaffRow[]> {
  const rows = await db.muddakirStaff.findMany({ where: { endedAt: null }, select: { userId: true, role: true } });
  const ids = [...new Set(rows.map((r) => r.userId))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, nameAsInId: true } }) : [];
  const nameBy = new Map(users.map((u) => [u.id, u.nameAsInId]));
  return rows.map((r) => ({ userId: r.userId, name: nameBy.get(r.userId) ?? "—", role: r.role })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

// ── مقترحو الإشراف (§٢): من أتمّ نصف القرآن فأكثر ──

/** نصف المصحف (٦٠٤ وجهاً ÷ ٢). الوجه محفوظٌ إن لم يكن state = NEW (كـgetStageProgress). */
export const HALF_QURAN_FACES = 302;

export interface SupervisorCandidate { userId: string; name: string; memorizedFaces: number }

/**
 * مقترحون لإسناد الإشراف: كلّ من أتمّ نصف القرآن فأكثر (§٢)، بصرف النظر عن طوره (فمن أنهى الحفظ
 * أولى). يُحسب المحفوظ بعدّ الأوجه التي ليست NEW. مرتّبون تنازليّاً بالمحفوظ.
 */
export async function listSupervisorCandidates(db: PrismaClient = prisma): Promise<SupervisorCandidate[]> {
  const grouped = await db.muddakirFace.groupBy({ by: ["studentId"], where: { state: { not: MuddakirFaceState.NEW } }, _count: { _all: true } });
  const enrolled = await enrolledHafizIds(db);
  const qualified = grouped.filter((g) => g._count._all >= HALF_QURAN_FACES && enrolled.has(g.studentId));
  if (!qualified.length) return [];
  const faceBy = new Map(qualified.map((g) => [g.studentId, g._count._all]));
  const students = await db.student.findMany({ where: { id: { in: qualified.map((g) => g.studentId) } }, select: { id: true, userId: true, user: { select: { nameAsInId: true } } } });
  return students
    .map((s) => ({ userId: s.userId, name: s.user.nameAsInId, memorizedFaces: faceBy.get(s.id) ?? 0 }))
    .sort((a, b) => b.memorizedFaces - a.memorizedFaces);
}

export interface AssignableUser { id: string; name: string }

/** مستخدمون نشطون لإسناد أدوار مدّكر — إلا طالباً لا وظيفة له وليس ملحقاً بالبرنامج. */
export async function listAssignableUsers(db: PrismaClient = prisma): Promise<AssignableUser[]> {
  const users = await db.user.findMany({ where: { isActive: true }, select: { id: true, nameAsInId: true, roles: true, student: { select: { id: true } } } });
  const enrolled = await enrolledHafizIds(db);
  const shown = users.filter((u) => !(u.student || u.roles.includes(Role.STUDENT)) || jobRoles(u.roles).length > 0 || (!!u.student && enrolled.has(u.student.id)));
  return shown.map((u) => ({ id: u.id, name: u.nameAsInId })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

/** هل الفاعل مدير منصّة (يحقّ له تعيين «مدير البرنامج»)؟ */
export const isPlatformManagerRoles = (roles: readonly Role[]): boolean => isPlatformManager(roles);

// ── حارس المسارات: يسمح لمدير المنصّة أو ذوي أدوار مدّكر بحسب الحاجة ──

export type MuddakirNeed = "view" | "move" | "meet" | "manage" | "supervise" | "examine";
export interface MuddakirActor extends Actor { caps: MuddakirCaps }

/** يصادق الطلب ويتحقّق من صلاحيّة مدّكر المطلوبة؛ يرمي 403 إن لم تتوفّر. */
export async function requireMuddakir(req: Request, need: MuddakirNeed, db: PrismaClient = prisma): Promise<MuddakirActor> {
  const actor = await requireAuth(req, db);
  const caps = await muddakirCaps(db, actor);
  if (!caps[need]) throw aerr("notAuthorizedInMuddakir");
  return { ...actor, caps };
}
