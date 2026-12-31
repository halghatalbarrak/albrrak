import { Prisma, type PrismaClient, PointGrantSource, ProgramKey, Role, StudentState } from "@prisma/client";

import { makkahDayDate } from "@/lib/makkah-day";
import { normalizeArabic } from "@/lib/normalize-arabic";
import { prisma } from "@/lib/prisma";
import { defaultAuthProvider, type AuthProvider } from "./auth-provider";
import { aerr, verr } from "./errors";
import { MUDDAKIR_AUTO_EVENTS } from "./muddakir-config";
import { enrolledHafizIds } from "./muddakir-profile";
import { chatId } from "./muddakir-trial-period";
import { activeStaffRoles, PLATFORM_MANAGE_ROLES } from "./muddakir-staff";
import { lockStudentRow, MUDDAKIR_ITEM_IDS, POINTS_ITEM_PREFIX } from "./points-ledger";

// ═══════════════ الفصل النهائيّ من مُدَّكِر (قرار مدير المنصّة، ديسمبر ٢٠٢٦) ═══════════════
//
// الاستثناء الوحيد من «لا حذف». لإدارة المنصّة وحدها، ولمن هو ملتحقٌ الآن. خطّةٌ واحدة (`planOf`) تجمع
// ما سيُحذف بمعرّفاته: الصفحة تعرض أعداده، والتنفيذ يحذفه نفسَه في معاملةٍ واحدة. وسجلّات غيره لا تُمسّ.

type Tx = Prisma.TransactionClient;
type Actor = { id: string; roles: Role[] };
type Row = { id: string };
/** جدولٌ يُختار باسمه. */
interface Table { findMany(a: { where: object; select: { id: true } }): Promise<Row[]>; deleteMany(a: { where: object }): Promise<{ count: number }> }
const table = (tx: Tx, model: string) => (tx as unknown as Record<string, Table>)[model[0]!.toLowerCase() + model.slice(1)]!;

export const PROGRAM_GROUPS = ["enrolment", "days", "pages", "errors", "tests", "people", "quran", "points", "messages", "log"] as const;
export const ACCOUNT_GROUPS = ["login", "guardians", "baydar", "notes", "chats", "home", "other"] as const;
export type ExpelGroup = (typeof PROGRAM_GROUPS)[number] | (typeof ACCOUNT_GROUPS)[number];
/** لماذا يبقى حسابه. */
export type KeepReason = "ROLE" | "PROGRAM" | "CHILDREN";

export interface ExpelPreview {
  studentId: string; name: string; paused: boolean;
  /** ما سيُحذف وعدد سجلّاته. */
  program: { group: ExpelGroup; count: number }[];
  account: { group: ExpelGroup; count: number }[];
  /** فارغة: يُحذف حسابه أيضاً. */
  keep: KeepReason[];
  /** حفّاظٌ يسمّع لهم الآن، فيبقون بلا مسمّع. */
  listeningTo: number;
  /** ثمارٌ لم يستلمها، فترجع إلى المخزون. */
  undelivered: number;
}

/** ما يخصّ الحساب من الجداول ذات `studentId`. وما لم يُذكر، ومنه جدولٌ يُضاف لاحقاً، «غير ذلك»: يُحذف أيضاً. */
const GROUP_OF: Record<string, ExpelGroup> = {
  GuardianLink: "guardians", Application: "login", KidDeviceChild: "login", KidLink: "login", EmergencyAccessLog: "login",
  GiftSuggestion: "baydar", StudentCode: "baydar", PurchaseRequest: "baydar", Purchase: "baydar", PointTransaction: "baydar", PointEntry: "baydar", AutoGrant: "baydar", BadgeGrant: "baydar",
  StudentNote: "notes", EventConsent: "notes", GuardianMessage: "notes", FollowUpDone: "notes", DisplayScreen: "home", HomeTv: "home",
};
/** سجلّات برنامجٍ آخر: وجود شيءٍ منها يُبقي الحساب، ولو انتهى قيده فيه. */
const OTHER_PROGRAM_MODELS = ["DailySession", "Hasad", "HasadCase", "StageProgress", "StageExam", "QaidahDailyEval", "TrackAssignment", "MaraqiPlacement", "PaceTest", "DeferredSession", "DrawLot"];
const MARK_SOURCES = ["MUDDAKIR", "EXAMINER", "QURAN_DAY"];
const EXPEL_LABEL = "حُذف حافظ";
const FLOOR_ITEM_ID = `${POINTS_ITEM_PREFIX}floor`;
const CHUNK = 10_000;
const chunks = (ids: string[]): string[][] => Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => ids.slice(i * CHUNK, (i + 1) * CHUNK));

async function planOf(tx: Tx, studentId: string) {
  const student = await tx.student.findUnique({ where: { id: studentId }, include: { user: true, enrollments: { include: { program: { select: { key: true } } } } } });
  if (!student || !(await enrolledHafizIds(tx)).has(studentId)) throw verr("hafizNotEnrolledInMuddakir");
  const { user, userId } = student;
  const mine = { studentId };

  // ── أيّام قيده في مُدَّكِر وحده ──
  const isOurs = (e: { program: { key: ProgramKey } | null }) => e.program?.key === ProgramKey.MUDDAKIR;
  const spans = student.enrollments.map((e) => ({ ours: isOurs(e), from: makkahDayDate(e.startedAt), to: e.endedAt ? makkahDayDate(e.endedAt) : "9999" }));
  const ours = (day: string) => { const of = spans.filter((s) => s.from <= day && day <= s.to); return of.length > 0 && of.every((s) => s.ours); };
  const attendance = (await tx.attendance.findMany({ where: mine, select: { id: true, date: true } })).map((a) => ({ id: a.id, ours: ours(a.date.toISOString().slice(0, 10)) }));

  // ── أيبقى حسابه؟ عند الشكّ يبقى: الحذف لا رجعة فيه ──
  const [staff, taught, wrote, viewed, children, history, ...others] = await Promise.all([
    activeStaffRoles(tx, userId), tx.circleTeacher.count({ where: { teacherId: userId } }), tx.studentNote.count({ where: { OR: [{ authorId: userId }, { reviewedById: userId }] } }),
    tx.nationalIdAccessLog.count({ where: { viewerId: userId } }), tx.guardianLink.count({ where: { guardianId: userId } }),
    tx.programEnrollmentHistory.findMany({ where: mine, select: { id: true, programId: true } }),
    ...OTHER_PROGRAM_MODELS.map(async (m) => (await table(tx, m).findMany({ where: mine, select: { id: true } })).length),
  ]);
  const programId = student.enrollments.find(isOurs)!.programId!;
  const keep: KeepReason[] = [];
  if (user.roles.some((r) => r !== Role.STUDENT && r !== Role.GUARDIAN) || staff.length || taught || wrote || viewed) keep.push("ROLE");
  if (spans.some((s) => !s.ours) || history.some((h) => h.programId !== programId) || (student.pendingProgramId && student.pendingProgramId !== programId) || attendance.some((a) => !a.ours) || others.some(Boolean)) keep.push("PROGRAM");
  if (children || user.roles.includes(Role.GUARDIAN)) keep.push("CHILDREN");

  // ── ما يُحذف: كلّ سجلٍّ مرّةً، في أوّل بابٍ يطلبه ──
  const doomed = new Map<string, Map<string, ExpelGroup>>();
  const take = (model: string, group: ExpelGroup, rows: Row[]) => {
    const of = doomed.get(model) ?? doomed.set(model, new Map()).get(model)!;
    for (const r of rows) if (!of.has(r.id)) of.set(r.id, group);
  };
  const find = async (model: string, group: ExpelGroup, where: object = mine) => take(model, group, await table(tx, model).findMany({ where, select: { id: true } }));
  const idsOf = (model: string) => [...(doomed.get(model)?.keys() ?? [])];

  take("Enrollment", "enrolment", student.enrollments.filter(isOurs));
  take("ProgramEnrollmentHistory", "enrolment", history.filter((h) => h.programId === programId));
  await find("MuddakirProfile", "enrolment");
  await find("MuddakirDay", "days");
  await find("MuddakirDayFace", "days", { dayId: { in: idsOf("MuddakirDay") } });
  for (const m of ["MuddakirWardDay", "MuddakirWeek", "MuddakirMeetingAttendance", "MuddakirMeetingStop", "MuddakirPledge", "MuddakirEvent", "MuddakirDegreeRaise", "MuddakirTrackRequest"]) await find(m, "days");
  take("Attendance", "days", attendance.filter((a) => a.ours));
  await find("MuddakirFace", "pages");
  await find("MuddakirError", "errors");
  // المراجعة على موضعٍ لا على مصدر: تبقى إن كان على موضعها علامةٌ من برنامجٍ آخر.
  const [marks, reviews] = await Promise.all([tx.mushafMark.findMany({ where: mine }), tx.mushafReview.findMany({ where: mine })]);
  take("MushafMark", "errors", marks.filter((m) => MARK_SOURCES.includes(m.source)));
  take("MushafReview", "errors", reviews.filter((r) => !marks.some((m) => !MARK_SOURCES.includes(m.source) && m.surah === r.surah && m.ayah === r.ayah && m.word === r.word)));
  await find("MuddakirRecitation", "tests");
  take("Certificate", "tests", (await tx.certificate.findMany({ where: mine, select: { id: true, template: true } })).filter((x) => x.template.startsWith("MUDDAKIR")));
  for (const m of ["MuddakirSupervision", "MuddakirDeputy", "MuddakirListening", "MuddakirAdminRequest", "MuddakirNotice"]) await find(m, "people");
  await find("MuddakirNotice", "people", { userId, kind: { in: ["MEETING_SOON", "HASAD_SOON"] } }); // تذكيراته
  // فترته التجريبية ومحادثته مع رفيقها.
  for (const m of ["MuddakirTrial", "MuddakirTrialAnswer"]) await find(m, "days");
  for (const id of idsOf("MuddakirTrial")) {
    await find("Conversation", "people", { id: { startsWith: chatId(id, "") } });
    for (const m of ["Message", "ConversationMember"]) await find(m, "people", { conversationId: { startsWith: chatId(id, "") } });
  }
  await find("MuddakirAdminRequest", "people", { OR: [{ payload: { path: ["studentId"], equals: studentId } }, { payload: { path: ["userId"], equals: userId } }] });
  await find("MuddakirListener", "people", { userId });
  for (const m of ["QuranDayAttendance", "QuranDayTurn", "QuranDayApology", "QuranDaySuspension", "QuranDayEvent"]) await find(m, "quran");
  await find("QuranDayBoard", "quran", { listenerUserId: userId });
  // محادثات إيقافه كاملةً، بما كتبته الإدارة فيها: معرّف المحادثة معرّف الإيقاف.
  const stops = idsOf("QuranDaySuspension");
  await find("Conversation", "quran", { id: { in: stops } });
  for (const m of ["Message", "ConversationMember"]) await find(m, "quran", { conversationId: { in: stops } });

  // نقاط البرنامج: بنود الدفتر الجديد، وبنود أحداث مُدَّكِر القديمة بما عُكس منها.
  const events = [...MUDDAKIR_AUTO_EVENTS];
  const [rules, grants] = await Promise.all([
    tx.autoGrantRule.findMany({ where: { eventType: { in: events } }, select: { pointItemId: true } }), tx.autoGrant.findMany({ where: { ...mine, eventType: { in: events } }, select: { id: true, pointTransactionId: true } }),
  ]);
  await find("PointEntry", "points", { ...mine, rule: { not: "HASAD" } });
  take("AutoGrant", "points", grants);
  const granted = await tx.pointTransaction.findMany({ where: { id: { in: grants.map((g) => g.pointTransactionId) } }, select: { id: true, pointItemId: true } });
  take("PointTransaction", "points", granted);
  await find("PointTransaction", "points", { ...mine, OR: [
    { pointItemId: { in: [...MUDDAKIR_ITEM_IDS, ...rules.map((r) => r.pointItemId)] } },
    { pointItemId: { in: granted.map((g) => g.pointItemId) }, note: { startsWith: "عكس" } },
  ] });

  const [letters, follows] = await Promise.all([tx.guardianMessage.findMany({ where: mine, select: { id: true, createdAt: true } }), tx.followUpDone.findMany({ where: mine, select: { id: true, createdAt: true } })]);
  take("GuardianMessage", "messages", letters.filter((x) => ours(makkahDayDate(x.createdAt))));
  take("FollowUpDone", "messages", follows.filter((x) => ours(makkahDayDate(x.createdAt))));

  const wipe = keep.length === 0;
  if (wipe) {
    await find("MuddakirStaff", "login", { userId }); // أدوارٌ انتهت: النشط يُبقي الحساب
    // كلّ جدولٍ فيه `studentId`، ولو أُضيف بعد اليوم.
    for (const m of Prisma.dmmf.datamodel.models) if (m.fields.some((f) => f.name === "studentId")) await find(m.name, GROUP_OF[m.name] ?? "other");
    await find("ConsentHistory", "notes", { consentId: { in: idsOf("EventConsent") } });
    await find("NationalIdAccessLog", "login", { subjectId: userId });
    await find("ActivationLink", "login", { userId });
    for (const m of ["DisplayScreenToken", "DisplaySlide", "DisplayGroup", "DisplaySchedule"]) await find(m, "home", { screenId: { in: idsOf("DisplayScreen") } });
    // ثمرةٌ له وحده. وإن طلبها غيره من قبلُ بقيت.
    const gifts = await tx.marketItem.findMany({ where: { OR: [{ targetStudentId: studentId }, { audienceStudentId: studentId }] }, select: { id: true } });
    const wanted = { marketItemId: { in: gifts.map((g) => g.id) }, studentId: { not: studentId } };
    const shared = new Set([...(await tx.purchase.findMany({ where: wanted })), ...(await tx.purchaseRequest.findMany({ where: wanted }))].map((x) => x.marketItemId));
    take("MarketItem", "baydar", gifts.filter((g) => !shared.has(g.id)));
    // رسائله هو. ورسائل غيره تبقى في محادثاتها، والمحادثة التي لم يبق فيها شيء تُحذف.
    await find("Message", "chats", { senderId: userId });
    await find("ConversationMember", "chats", { userId });
    const talks = await tx.conversation.findMany({ where: { isGroup: false, id: { in: (await tx.conversationMember.findMany({ where: { userId } })).map((x) => x.conversationId) } }, select: { id: true } });
    const alive = new Set((await tx.message.findMany({ where: { conversationId: { in: talks.map((x) => x.id) }, senderId: { not: userId } }, select: { conversationId: true } })).map((x) => x.conversationId));
    take("Conversation", "chats", talks.filter((x) => !alive.has(x.id)));
    await find("ConversationMember", "chats", { conversationId: { in: idsOf("Conversation") } });
    take("Student", "login", [student]);
    take("User", "login", [user]);
  }

  // ── أثره في السجلّات: ما كُتب عن أيّ سجلٍّ يُحذف، وما كُتب عنه في مُدَّكِر ──
  const about = [...new Set([...doomed.values()].flatMap((m) => [...m.keys()]))];
  for (const ids of chunks(about)) {
    await find("AuditLog", "log", { entityId: { in: ids } });
    await find("Event", "log", { subjectId: { in: ids } });
    await find("Approval", "log", { subjectId: { in: ids } });
  }
  await find("AuditLog", "log", { OR: [{ entityId: studentId, entity: { in: ["MuddakirProfile", "MuddakirSupervision"] } }, { entityId: userId, entity: "MuddakirListener" }] });
  const certificates = new Set(idsOf("Certificate"));
  take("Event", "log", (await tx.event.findMany({ where: { subjectId: studentId }, select: { id: true, type: true, payload: true } })).filter((e) => {
    const p = (e.payload ?? {}) as { rule?: string; eventType?: string; certificateId?: string };
    return e.type.startsWith("MUDDAKIR") || (e.type.startsWith("POINTS_") && ((p.rule && p.rule !== "HASAD") || p.eventType?.startsWith("MUDDAKIR"))) || (!!p.certificateId && certificates.has(p.certificateId));
  }));

  const purchases = wipe ? await tx.purchase.findMany({ where: { ...mine, deliveredAt: null }, select: { marketItemId: true } }) : [];
  // الرحلة ليست ثمرةً تُسلَّم: مقعده يرجع إن لم يحن موعدها.
  const gone = new Set((await tx.eventMeta.findMany({ where: { marketItemId: { in: purchases.map((p) => p.marketItemId) }, departureAt: { lte: new Date() } }, select: { marketItemId: true } })).map((e) => e.marketItemId));
  return { student, user, programId, doomed, keep, wipe, giveBack: purchases.map((p) => p.marketItemId).filter((id) => !gone.has(id)) };
}

const assertPlatform = (actor: Actor) => { if (!actor.roles.some((r) => PLATFORM_MANAGE_ROLES.includes(r))) throw aerr("notAuthorizedInMuddakir"); };
const LIMITS = { timeout: 55_000, maxWait: 10_000 };

/** ما سيُحذف وعدده، ولا يغيّر شيئاً. */
export async function expelPreview(actor: Actor, studentId: string, db: PrismaClient = prisma): Promise<ExpelPreview> {
  assertPlatform(actor);
  return db.$transaction(async (tx) => {
    const p = await planOf(tx, studentId);
    const count = new Map<ExpelGroup, number>();
    for (const of of p.doomed.values()) for (const g of of.values()) count.set(g, (count.get(g) ?? 0) + 1);
    const list = (groups: readonly ExpelGroup[]) => groups.flatMap((group) => (count.has(group) ? [{ group, count: count.get(group)! }] : []));
    return {
      studentId, name: p.user.nameAsInId, paused: p.student.enrollments.some((e) => !e.endedAt && !!e.suspendedAt),
      program: list(PROGRAM_GROUPS), account: list(ACCOUNT_GROUPS), keep: p.keep,
      listeningTo: await tx.muddakirListening.count({ where: { listenerUserId: p.user.id, endedAt: null, studentId: { not: studentId } } }), undelivered: p.giveBack.length,
    };
  }, LIMITS);
}

/**
 * الفصل النهائيّ. `typedName` اسمه كاملاً، و`wipesAccount` ما رآه المدير في الصفحة: إن تغيّر حاله بعدها يُعاد العرض.
 * حساب الدخول خارج القاعدة، فيُحذف آخراً داخل المعاملة: إن تعذّر رجع كلّ شيء.
 */
export async function expelForever(actor: Actor, input: { studentId: string; typedName: unknown; wipesAccount: unknown }, db: PrismaClient = prisma, provider: AuthProvider = defaultAuthProvider): Promise<{ accountDeleted: boolean }> {
  assertPlatform(actor);
  const { studentId } = input;
  return db.$transaction(async (tx) => {
    await lockStudentRow(tx, studentId);
    const { student, user, programId: doomedProgram, doomed, wipe, giveBack } = await planOf(tx, studentId);
    if (typeof input.typedName !== "string" || normalizeArabic(input.typedName) !== normalizeArabic(user.nameAsInId)) throw verr("expelNameMismatch");
    if (input.wipesAccount !== wipe) throw verr("expelChanged");
    // وهو على لوحةٍ أو في صفّ يومٍ مفتوح، يختلّ توزيع غيره.
    const open = (await tx.quranDay.findMany({ where: { closedAt: null }, select: { id: true } })).map((d) => d.id);
    if (open.length && (await Promise.all([
      tx.quranDayBoard.count({ where: { dayId: { in: open }, listenerUserId: user.id } }), tx.quranDayAttendance.count({ where: { dayId: { in: open }, studentId } }),
      tx.quranDayEvent.count({ where: { dayId: { in: open }, OR: [{ studentId }, { listenerUserId: user.id }] } }),
    ])).some(Boolean)) throw verr("expelQuranDayOpen");

    // ما يشير إليه عند غيره: ينتهي إسناده، ولا يُحذف سجلّ أحد.
    const now = new Date();
    await tx.muddakirListening.updateMany({ where: { listenerUserId: user.id, endedAt: null }, data: { endedAt: now } });
    for (const model of ["Message", "QuranDaySuspension", "AuditLog"]) for (const ids of chunks([...(doomed.get(model)?.keys() ?? [])])) await tx.messageRead.deleteMany({ where: { messageId: { in: ids } } });
    await tx.muddakirTrial.updateMany({ where: { companionId: studentId }, data: { companionId: null, companionSince: null } });
    if (wipe) {
      await tx.muddakirSupervision.updateMany({ where: { supervisorId: user.id, endedAt: null }, data: { endedAt: now } });
      await tx.muddakirDeputy.updateMany({ where: { deputyId: user.id, cancelledAt: null }, data: { cancelledAt: now, cancelledBy: actor.id } });
      for (const id of giveBack) await tx.marketItem.updateMany({ where: { id, stock: { not: null } }, data: { stock: { increment: 1 } } });
      for (const p of await tx.phoneInvite.findMany({ where: { studentIds: { has: studentId } } })) {
        const studentIds = p.studentIds.filter((x) => x !== studentId);
        if (studentIds.length) await tx.phoneInvite.update({ where: { id: p.id }, data: { studentIds } });
        else await tx.phoneInvite.delete({ where: { id: p.id } });
      }
      await tx.phoneInvite.updateMany({ where: { resolvedUserId: user.id }, data: { resolvedUserId: null } });
      await tx.messageRead.deleteMany({ where: { userId: user.id } });
      await tx.kidCode.deleteMany({ where: { subjectId: { in: [studentId, user.id] } } });
    }

    const his = wipe ? (await tx.kidDeviceChild.findMany({ where: { studentId }, select: { deviceId: true } })).map((d) => d.deviceId) : [];
    // الطالب ثمّ المستخدم آخراً: غيرهما يشير إليهما.
    const last = ["Student", "User"];
    for (const model of [...[...doomed.keys()].filter((m) => !last.includes(m)), ...(wipe ? last : [])])
      for (const ids of chunks([...doomed.get(model)!.keys()])) await table(tx, model).deleteMany({ where: { id: { in: ids } } });

    if (wipe) {
      // جهاز الابن الذي لم يبق فيه ابنٌ يُفصل، كما يفصله وليّه.
      const shared = new Set((await tx.kidDeviceChild.findMany({ where: { deviceId: { in: his }, endedAt: null }, select: { deviceId: true } })).map((d) => d.deviceId));
      await tx.kidDevice.updateMany({ where: { activeStudentId: studentId }, data: { activeStudentId: null } });
      await tx.kidDevice.updateMany({ where: { id: { in: his.filter((id) => !shared.has(id)) }, endedAt: null }, data: { endedAt: now, sealed: null } });
    } else {
      await tx.student.update({ where: { id: studentId }, data: { state: StudentState.WITHDRAWN, ...(student.pendingProgramId === doomedProgram ? { pendingProgramId: null } : {}) } });
      // صرف من نقاط البرنامج قبل حذفها: لا ينزل رصيده عن الصفر.
      const left = (await tx.pointTransaction.aggregate({ where: { studentId }, _sum: { amount: true } }))._sum.amount ?? 0;
      if (left < 0) {
        await tx.pointItem.createMany({ data: [{ id: FLOOR_ITEM_ID, nameAr: "تسوية الرصيد", value: 1, grantSource: PointGrantSource.AUTO }], skipDuplicates: true });
        await tx.pointTransaction.create({ data: { studentId, pointItemId: FLOOR_ITEM_ID, amount: -left, grantSource: PointGrantSource.AUTO, note: "تسوية الرصيد" } });
      }
    }
    // بلا اسمه ولا معرّفه.
    await tx.auditLog.create({ data: { action: "PURGE", entity: "Hafiz", entityId: "-", actorId: actor.id, label: EXPEL_LABEL } });
    if (wipe && user.authId) await provider.deleteAuthUser({ authId: user.authId }).catch((e: { status?: number }) => { if (e?.status !== 404) throw e; });
    return { accountDeleted: wipe };
  }, LIMITS);
}
