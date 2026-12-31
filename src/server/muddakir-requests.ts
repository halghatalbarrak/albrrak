import { MuddakirDeliveryMode, MuddakirRequestStatus, MuddakirRequestType, type Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { emitEvent } from "./events";
import { verr, aerr } from "./errors";
import { muddakirCaps, assignStaff, endStaff, activeStaffRoles, assertMuddakirExclusivity, managerIds, type MuddakirActor, type MuddakirCaps } from "./muddakir-staff";
import { MuddakirStaffRole } from "@prisma/client";
import { enrollInMuddakir, assignSupervisor } from "./muddakir-enrollment";
import { setStageMode } from "./muddakir-stages";
import { setMuddakirPointItem, setMuddakirSetting, setTathbitDegree } from "./muddakir-config";
import { AutoEventType } from "@prisma/client";
import { setLegacyPosition } from "./muddakir-legacy";

// ═══════════════ طلبات الإداريّ (§٢، و٢) ═══════════════
//
// الإداريّ يطّلع بلا موافقة، وكلّ إجراءٍ يغيّر شيئاً يُنشئ طلباً معلّقاً. مدير البرنامج يوافق
// (فيُنفَّذ **بالدالّة نفسها** التي ينفّذها مباشرةً، داخل معاملة، مرّةً واحدة) أو يرفض بسبب. ويلغي
// الإداريّ طلبه المعلّق. append-only (لا حذف، لا تعديل بعد الإرسال).

export interface CreateRequestArgs { actorUserId: string; type: MuddakirRequestType; payload: Prisma.InputJsonValue; studentId?: string }

/** يُنشئ طلباً معلّقاً (الإداريّ). لا ينفّذ شيئاً. */
export async function createRequest(args: CreateRequestArgs, db: PrismaClient = prisma): Promise<{ id: string }> {
  const r = await db.muddakirAdminRequest.create({
    data: { type: args.type, payload: args.payload, studentId: args.studentId ?? null, requestedBy: args.actorUserId },
    select: { id: true },
  });
  await emitEvent(db, { type: "MUDDAKIR_REQUEST_CREATED", subjectType: "MuddakirAdminRequest", subjectId: r.id, actorId: args.actorUserId, payload: { type: args.type } });
  return r;
}

/**
 * ينفّذ طلباً موافَقاً عليه بالدالّة المباشرة نفسها التي ينفّذها المدير. تُفتَح هذه الدوالّ معاملاتها
 * الخاصّة، فيُمرَّر إليها العميل الكامل لا معاملةً متداخلة (لا تداخل معاملات). الحجز الذرّيّ في
 * decideRequest هو ما يمنع التنفيذ مرّتين.
 */
async function executeRequest(db: PrismaClient, type: MuddakirRequestType, payload: Record<string, unknown>, executorId: string): Promise<void> {
  switch (type) {
    case MuddakirRequestType.ENROLL: {
      if (typeof payload.studentId !== "string") throw verr("hafizRequired");
      const deliveryMode = payload.deliveryMode === MuddakirDeliveryMode.REMOTE ? MuddakirDeliveryMode.REMOTE : MuddakirDeliveryMode.IN_PERSON;
      const track = typeof payload.track === "number" ? payload.track : undefined, supervisorId = typeof payload.supervisorId === "string" ? payload.supervisorId : undefined;
      await enrollInMuddakir({ studentId: payload.studentId, actorId: executorId, deliveryMode, track, supervisorId }, db);
      return;
    }
    case MuddakirRequestType.ASSIGN_SUPERVISOR: {
      if (typeof payload.studentId !== "string" || typeof payload.supervisorId !== "string") throw verr("hafizAndSupervisorRequired");
      await assignSupervisor({ studentId: payload.studentId, supervisorId: payload.supervisorId, actorId: executorId }, db);
      return;
    }
    case MuddakirRequestType.SET_MODE: {
      if (typeof payload.studentId !== "string" || (payload.mode !== "ACTIVE" && payload.mode !== "REVIEW_ONLY")) throw verr("hafizAndModeRequired");
      await setStageMode({ actorUserId: executorId, studentId: payload.studentId, mode: payload.mode }, db);
      return;
    }
    case MuddakirRequestType.SET_SETTING: {
      if (typeof payload.key !== "string" || payload.value === undefined) throw verr("keyAndValueRequired");
      await setMuddakirSetting(payload.key, payload.value as Prisma.InputJsonValue, executorId, db);
      return;
    }
    case MuddakirRequestType.SET_TATHBIT_LADDER: {
      if (typeof payload.degreeNo !== "number" || typeof payload.patch !== "object" || payload.patch == null) throw verr("degreeAndPatchRequired");
      await setTathbitDegree(payload.degreeNo, payload.patch as { dailyJuz?: number; khatmaDays?: number; khatmaCount?: number; active?: boolean }, executorId, db);
      return;
    }
    case MuddakirRequestType.SET_POINT_ITEM: {
      if (typeof payload.nameAr !== "string" || typeof payload.value !== "number" || typeof payload.eventType !== "string") throw verr("pointItemDataRequired");
      await setMuddakirPointItem({ id: typeof payload.id === "string" ? payload.id : undefined, nameAr: payload.nameAr, value: payload.value, eventType: payload.eventType as AutoEventType, active: payload.active as boolean | undefined }, executorId, db);
      return;
    }
    case MuddakirRequestType.SET_STAFF: {
      if (typeof payload.targetUserId !== "string" || typeof payload.role !== "string" || (payload.action !== "assign" && payload.action !== "end")) {
        throw verr("staffAssignDataMissing");
      }
      const role = payload.role as MuddakirStaffRole;
      if (payload.action === "assign") await assignStaff({ actorUserId: executorId, targetUserId: payload.targetUserId, role }, db);
      else await endStaff({ actorUserId: executorId, targetUserId: payload.targetUserId, role }, db);
      return;
    }
    case MuddakirRequestType.SET_START_POSITION: {
      if (typeof payload.studentId !== "string" || typeof payload.page !== "number") throw verr("hafizRequired");
      await setLegacyPosition({ studentId: payload.studentId, page: payload.page, actorId: executorId }, db as PrismaClient);
      return;
    }
    default:
      throw verr("requestTypeNotExecuted");
  }
}

/** طلبات الإداريّ يعتمدها مدير مُدَّكِر وحده. وإن لم يكن للبرنامج مدير فإدارة المنصّة، لئلّا تقف. */
export async function decidesRequests(caps: MuddakirCaps, db: PrismaClient = prisma): Promise<boolean> {
  if (caps.staffRoles.includes(MuddakirStaffRole.MANAGER)) return true;
  return caps.manage && (await managerIds(db)).length === 0;
}

/**
 * يبتّ طلباً (مدير البرنامج): موافقةٌ (تنفيذٌ مرّةً واحدة بالدالّة المباشرة نفسها) أو رفضٌ بسبب.
 *
 * الحجز الذرّيّ: `UPDATE … WHERE status='PENDING'` ينقل صفّاً واحداً فقط؛ فإن كان العدد صفراً فقد بُتّ
 * الطلب (أو أُلغي) فيُرفَض. وبذلك لا يُبتّ/يُنفَّذ الطلب مرّتين حتى مع موافقتين متزامنتين. ثمّ يُنفَّذ
 * **خارج أيّ معاملةٍ متداخلة** (الدوالّ المباشرة تفتح معاملاتها). وإن فشل التنفيذ أُعيد الطلب إلى
 * PENDING وسُجِّل الخطأ، فلا يبقى موافَقاً بلا تنفيذ.
 */
export async function decideRequest(args: { actorUserId: string; requestId: string; decision: "APPROVED" | "REJECTED"; reason?: string }, db: PrismaClient = prisma): Promise<{ status: MuddakirRequestStatus }> {
  const actor = await db.user.findUnique({ where: { id: args.actorUserId }, select: { roles: true } });
  if (!actor) throw aerr("userNotFound");
  if (!(await decidesRequests(await muddakirCaps(db, { id: args.actorUserId, roles: actor.roles }), db))) throw aerr("decideManagerOnly");
  if (args.decision === "REJECTED" && !args.reason?.trim()) throw verr("rejectReasonRequiredMuddakir");

  const now = new Date();
  const nextStatus = args.decision === "APPROVED" ? MuddakirRequestStatus.APPROVED : MuddakirRequestStatus.REJECTED;
  // حجزٌ ذرّيّ: صفٌّ واحدٌ معلّقٌ فقط ينتقل — فلا يُبتّ/يُنفَّذ مرّتين (حتى مع موافقتين متزامنتين).
  const claim = await db.muddakirAdminRequest.updateMany({
    where: { id: args.requestId, status: MuddakirRequestStatus.PENDING },
    data: { status: nextStatus, decidedBy: args.actorUserId, decidedAt: now, decisionReason: args.decision === "REJECTED" ? args.reason!.trim() : null },
  });
  if (claim.count !== 1) throw verr("requestNotPending");

  if (args.decision === "APPROVED") {
    try {
      const req = await db.muddakirAdminRequest.findUniqueOrThrow({ where: { id: args.requestId }, select: { type: true, payload: true } });
      await executeRequest(db, req.type, (req.payload ?? {}) as Record<string, unknown>, args.actorUserId);
      await db.muddakirAdminRequest.update({ where: { id: args.requestId }, data: { executedAt: now } });
    } catch (e) {
      // فشل التنفيذ: أعِد الطلب معلّقاً (لم يُنفَّذ بعد) وسجّل الخطأ.
      await db.muddakirAdminRequest.updateMany({
        where: { id: args.requestId, status: MuddakirRequestStatus.APPROVED, executedAt: null },
        data: { status: MuddakirRequestStatus.PENDING, decidedBy: null, decidedAt: null },
      });
      await emitEvent(db, { type: "MUDDAKIR_REQUEST_EXEC_FAILED", subjectType: "MuddakirAdminRequest", subjectId: args.requestId, actorId: args.actorUserId, payload: { message: e instanceof Error ? e.message : String(e) } });
      throw e;
    }
  }
  await emitEvent(db, { type: "MUDDAKIR_REQUEST_DECIDED", subjectType: "MuddakirAdminRequest", subjectId: args.requestId, actorId: args.actorUserId, payload: { decision: args.decision } });
  return { status: nextStatus };
}

/** يلغي الإداريّ طلبه المعلّق (قبل البتّ). لصاحبه وحده. */
export async function cancelRequest(args: { actorUserId: string; requestId: string }, db: PrismaClient = prisma): Promise<{ cancelled: boolean }> {
  const r = await db.muddakirAdminRequest.updateMany({
    where: { id: args.requestId, requestedBy: args.actorUserId, status: MuddakirRequestStatus.PENDING },
    data: { status: MuddakirRequestStatus.CANCELLED },
  });
  if (r.count !== 1) throw verr("noPendingRequestForYou");
  return { cancelled: true };
}

export interface RequestRow { id: string; /** الحافظ أو من يُعيَّن. */ about: string | null; requestedByName: string; type: MuddakirRequestType; payload: unknown; studentId: string | null; requestedBy: string; requestedAt: Date; status: MuddakirRequestStatus; decisionReason: string | null }

type RawRow = { id: string; type: MuddakirRequestType; payload: Prisma.JsonValue; studentId: string | null; requestedBy: string; requestedAt: Date; status: MuddakirRequestStatus; decisionReason: string | null };
/** بالأسماء، ليعرف من يبتّ ما يعتمده. */
async function withNames(rows: RawRow[], db: PrismaClient): Promise<RequestRow[]> {
  const target = (r: RawRow) => (r.payload as { targetUserId?: string } | null)?.targetUserId;
  const [students, users] = await Promise.all([
    db.student.findMany({ where: { id: { in: rows.flatMap((r) => (r.studentId ? [r.studentId] : [])) } }, select: { id: true, user: { select: { nameAsInId: true } } } }),
    db.user.findMany({ where: { id: { in: rows.flatMap((r) => [r.requestedBy, target(r) ?? ""]) } }, select: { id: true, nameAsInId: true } }),
  ]);
  const name = new Map([...students.map((s) => [s.id, s.user.nameAsInId] as const), ...users.map((u) => [u.id, u.nameAsInId] as const)]);
  return rows.map((r) => ({ ...r, about: name.get(r.studentId ?? target(r) ?? "") ?? null, requestedByName: name.get(r.requestedBy) ?? "—" }));
}

/** الطلبات المعلّقة (صندوق المدير). */
export async function listPendingRequests(db: PrismaClient = prisma): Promise<RequestRow[]> {
  const rows = await db.muddakirAdminRequest.findMany({ where: { status: MuddakirRequestStatus.PENDING }, orderBy: { requestedAt: "desc" } });
  return withNames(rows, db);
}

/** طلبات الإداريّ نفسه (حالتها). */
export async function listMyRequests(actorUserId: string, db: PrismaClient = prisma): Promise<RequestRow[]> {
  const rows = await db.muddakirAdminRequest.findMany({ where: { requestedBy: actorUserId }, orderBy: { requestedAt: "desc" }, take: 100 });
  return withNames(rows, db);
}

/**
 * ينفّذ الإجراء مباشرةً إن كان الفاعل مديراً، أو يُنشئ طلباً معلّقاً إن كان إداريّاً. يرمي إن لم يكن
 * أحدَهما. (يستعمله مسار الإجراءات الإداريّة فيتفرّع بلا تكرار.)
 */
export async function performOrRequest<T>(
  actor: MuddakirActor,
  spec: { type: MuddakirRequestType; payload: Prisma.InputJsonValue; studentId?: string; direct: () => Promise<T> },
  db: PrismaClient = prisma,
): Promise<{ executed: boolean; requestId?: string; result?: T }> {
  if (actor.caps.manage) return { executed: true, result: await spec.direct() };
  if (actor.caps.admin) { const r = await createRequest({ actorUserId: actor.id, type: spec.type, payload: spec.payload, studentId: spec.studentId }, db); return { executed: false, requestId: r.id }; }
  throw aerr("actionManagerOrAdmin");
}

export interface SetStaffResult { applied: MuddakirStaffRole[]; requested: MuddakirStaffRole[] }

/**
 * واجهةٌ موحّدةٌ لتعيين طاقم مدّكر من نافذة الأدوار (و١): تُوازن أدوار المستخدم الحاليّة مع
 * المطلوبة، فتُعيّن الناقص وتُنهي الزائد. **التخزين في MuddakirStaff** كما هو (لا دور Role عامّ).
 * مدير المنصّة/البرنامج ⟵ تنفيذٌ مباشر (assignStaff/endStaff بحارسها: MANAGER لمدير المنصّة وحده)؛
 * والإداريّ ⟵ طلبٌ معلّقٌ لكلّ تغيير (SET_STAFF) يعتمده المدير. الإنهاء إلغاءٌ (endedAt) لا حذف.
 */
export async function setMuddakirStaffRoles(
  args: { actorUserId: string; targetUserId: string; desired: MuddakirStaffRole[] },
  db: PrismaClient = prisma,
): Promise<SetStaffResult> {
  const actorUser = await db.user.findUnique({ where: { id: args.actorUserId }, select: { roles: true } });
  if (!actorUser) throw aerr("userNotFound");
  const caps = await muddakirCaps(db, { id: args.actorUserId, roles: actorUser.roles });
  const current = await activeStaffRoles(db, args.targetUserId);
  const desired = [...new Set(args.desired)];
  const toAssign = desired.filter((r) => !current.includes(r));
  const toEnd = current.filter((r) => !desired.includes(r));
  if (toAssign.length === 0 && toEnd.length === 0) return { applied: [], requested: [] };
  if (!caps.manage && !caps.admin) {
    throw aerr("setStaffManagerOrApproved");
  }
  // تعيين مدير البرنامج وإنهاؤه لإدارة المنصّة وحدها: لا يُنشأ به طلبٌ لا يستطيع المدير اعتماده.
  if (!caps.manage && [...toAssign, ...toEnd].includes(MuddakirStaffRole.MANAGER)) throw aerr(toAssign.includes(MuddakirStaffRole.MANAGER) ? "assignManagerPlatformOnly" : "endManagerPlatformOnly");
  // الإداريّ: يُرفض الطلب المخالف للحصر عند الإنشاء أيضاً (لا طلبَ معلّقٌ فاسد). المدير المباشر
  // يتحقّق في assignStaff (بعد حارس MANAGER) فلا نُقدّم هذا عليه. (و١: وظيفةٌ واحدةٌ بلا دورٍ عامّ.)
  if (!caps.manage && caps.admin && desired.length > 0) {
    const targetRoles = (await db.user.findUnique({ where: { id: args.targetUserId }, select: { roles: true } }))?.roles ?? [];
    assertMuddakirExclusivity(targetRoles, desired);
  }
  const actor: MuddakirActor = { id: args.actorUserId, realActorId: args.actorUserId, roles: actorUser.roles, impersonating: false, previewMode: false, caps };
  const applied: MuddakirStaffRole[] = [];
  const requested: MuddakirStaffRole[] = [];
  const change = async (role: MuddakirStaffRole, action: "assign" | "end", direct: () => Promise<unknown>) => {
    const res = await performOrRequest(actor, { type: MuddakirRequestType.SET_STAFF, payload: { targetUserId: args.targetUserId, role, action }, direct }, db);
    (res.executed ? applied : requested).push(role);
  };
  for (const role of toAssign) await change(role, "assign", () => assignStaff({ actorUserId: args.actorUserId, targetUserId: args.targetUserId, role }, db));
  for (const role of toEnd) await change(role, "end", () => endStaff({ actorUserId: args.actorUserId, targetUserId: args.targetUserId, role }, db));
  return { applied, requested };
}
