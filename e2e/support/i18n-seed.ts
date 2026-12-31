/** بيانات وهميّة تملأ الصفحات لفحص اللغات. الأسماء المُدخلة لاتينيّة، فكلّ عربيٍّ ظاهرٍ من المنصّة نفسها. */
import type { MuddakirStaffRole, PrismaClient, Role } from "@prisma/client";

const DAY = 86_400_000;
const today = new Date(new Date().toISOString().slice(0, 10));
const ago = (n: number) => new Date(+today - n * DAY);

/** الأدوار المفحوصة، ومعرّف الدخول `i18n-<key>-auth`. */
export const ROLES: { key: string; roles: Role[]; staff?: MuddakirStaffRole }[] = [
  { key: "super", roles: ["SUPER_ADMIN"] },
  { key: "tech", roles: ["TECH_ADMIN"] },
  { key: "manager", roles: ["CIRCLE_MANAGER"] },
  { key: "registrar", roles: ["REGISTRAR"] },
  { key: "teacher", roles: ["TEACHER"] },
  { key: "reciter", roles: ["RECITER"] },
  { key: "arif", roles: ["ARIF", "STUDENT"] },
  { key: "student", roles: ["STUDENT"] },
  { key: "qaidah", roles: ["STUDENT"] },
  { key: "guardian", roles: ["GUARDIAN"] },
  { key: "seller", roles: ["SELLER"] },
  { key: "donor", roles: ["DONOR"] },
  { key: "mmanager", roles: [], staff: "MANAGER" },
  { key: "madmin", roles: [], staff: "ADMIN" },
  { key: "msupervisor", roles: [], staff: "SUPERVISOR" },
  { key: "mexaminer", roles: [], staff: "EXAMINER" },
  { key: "hafiz", roles: ["STUDENT"] },
  { key: "none", roles: [] },
];

const id = (k: string) => `i18n-${k}`;

export async function seedI18n(db: PrismaClient): Promise<Record<string, string>> {
  const params: Record<string, string> = {};
  if (await db.user.findUnique({ where: { id: id("super") } })) return found(db);

  for (const r of ROLES) {
    await db.user.create({ data: { id: id(r.key), authId: `${id(r.key)}-auth`, nameAsInId: `Demo ${r.key}`, gender: "MALE", roles: r.roles, phone: `9665990${String(ROLES.indexOf(r)).padStart(5, "0")}`, birthDate: new Date("2005-05-05") } });
    if (r.staff) await db.muddakirStaff.create({ data: { userId: id(r.key), role: r.staff, assignedBy: id("super") } });
  }
  const programs = Object.fromEntries((await db.program.findMany()).map((p) => [p.key, p]));
  const maraqi = programs.MARAQI!, qaidah = programs.QAIDAH_MADANIYYAH!, muddakir = programs.MUDDAKIR!;
  const circle = await db.circle.create({ data: { id: id("circle"), nameAr: "Demo circle", timeSlot: "ASR", gender: "MALE", programId: maraqi.id, teachers: { create: { teacherId: id("teacher") } } } });
  await db.circle.create({ data: { id: id("circle2"), nameAr: "Demo circle 2", timeSlot: "MAGHRIB", gender: "MALE", teachers: { create: { teacherId: id("super") } } } });
  await db.donorCircle.create({ data: { donorId: id("donor"), circleId: circle.id, startDate: ago(60) } });

  const lists = { idType: "هوية وطنية", familyStatus: "يعيش مع والديه", entityType: "حلقة مسجد", schoolStage: "ابتدائي" };
  const relation = await db.guardianRelation.findFirstOrThrow({ where: { nameAr: "أب" } });
  const nationality = await db.nationality.findFirstOrThrow({ where: { nameAr: "السعودية" } });
  const track = await db.track.findFirstOrThrow({ where: { programId: maraqi.id, isActive: true }, orderBy: { ordinal: "asc" } });
  const student = async (key: string, userKey: string, program: { id: string }, state: "IN_MARAQI" | "IN_QAIDAH" | "AWAITING_READING_TEST", placed = true) => {
    if (!ROLES.some((r) => r.key === userKey)) await db.user.create({ data: { id: id(userKey), nameAsInId: `Demo ${userKey}`, gender: "MALE", roles: ["STUDENT"], birthDate: new Date("2016-01-01") } });
    await db.student.create({ data: { id: id(key), userId: id(userKey), state, ...lists, emergencyName: "Demo contact", emergencyPhone: "966599000099", emergencyRelationId: relation.id } });
    await db.enrollment.create({ data: { studentId: id(key), circleId: placed ? circle.id : null, programId: program.id, startedAt: ago(90) } });
    await db.guardianLink.create({ data: { guardianId: id("guardian"), studentId: id(key), relationId: relation.id } });
  };
  await student("s-student", "student", maraqi, "IN_MARAQI");
  await student("s-arif", "arif", maraqi, "IN_MARAQI");
  await student("s-qaidah", "qaidah", qaidah, "IN_QAIDAH");
  await student("s-hafiz", "hafiz", muddakir, "IN_MARAQI");
  await student("s-wait", "wait", maraqi, "AWAITING_READING_TEST", false);
  await db.arifAppointment.create({ data: { circleId: circle.id, arifUserId: id("arif"), appointedBy: id("teacher") } });

  // مراقي: مرحلتان مكتملتان، وثالثةٌ جارية.
  const subs = await db.stage.findMany({ where: { programId: maraqi.id, kind: "SUB_STAGE" }, orderBy: { ordinal: "asc" }, take: 3 });
  const main = await db.stage.findFirstOrThrow({ where: { programId: maraqi.id, kind: "MAIN_STAGE" }, orderBy: { ordinal: "asc" } });
  await db.trackAssignment.create({ data: { studentId: id("s-student"), trackId: track.id, startedAt: ago(80) } });
  await db.trackAssignment.create({ data: { studentId: id("s-arif"), trackId: track.id, startedAt: ago(80) } });
  for (const [i, s] of subs.entries())
    for (const who of ["s-student", "s-arif"])
      await db.stageProgress.create({ data: { studentId: id(who), stageId: s.id, state: i < 2 ? "COMPLETED" : "AWAITING_HASAD", startedAt: ago(70), completedAt: i < 2 ? ago(30) : null, readyDeclaredAt: i < 2 ? null : ago(1) } });
  const lesson = await db.stage.findFirstOrThrow({ where: { programId: qaidah.id, kind: "LESSON" }, orderBy: { ordinal: "asc" } });
  await db.stageProgress.create({ data: { studentId: id("s-qaidah"), stageId: lesson.id, state: "IN_PROGRESS", startedAt: ago(20) } });
  for (let i = 1; i <= 20; i++) {
    const date = ago(i);
    if (date.getUTCDay() > 4) continue;
    for (const [n, who] of ["s-student", "s-arif", "s-qaidah", "s-hafiz"].entries()) {
      const status = (["PRESENT", "LATE", "ABSENT_UNEXCUSED", "ABSENT_EXCUSED"] as const)[(i + n) % 4]!;
      await db.attendance.create({ data: { studentId: id(who), circleId: circle.id, date, status, recordedBy: id("teacher"), lateMinutes: status === "LATE" ? 10 : null, uploadedAt: date } });
      if (n < 2 && status === "PRESENT") await db.dailySession.create({ data: { studentId: id(who), circleId: circle.id, date, hifzFromSurah: 2, hifzFromAyah: 141 - i * 3, hifzToSurah: 2, hifzToAyah: 143 - i * 3, hifzAttempts: 1, hifzMastered: i % 3 > 0, hifzTeacherId: id("teacher"), tarseekhDone: true, tarseekhGrade: "GOOD", murajaahDone: true, murajaahCount: 2, murajaahGrade: "WEAK" } });
    }
  }
  await db.qaidahDailyEval.create({ data: { studentId: id("s-qaidah"), date: ago(3), result: "MASTERED", lessonId: lesson.id, evaluatedById: id("teacher") } });
  await db.hasad.create({ data: { studentId: id("s-student"), stageId: subs[0]!.id, reciterId: id("reciter"), conductedAt: ago(5), fromSurah: subs[0]!.fromSurah ?? 1, fromAyah: subs[0]!.fromAyah ?? 1, toSurah: subs[0]!.toSurah ?? 1, toAyah: subs[0]!.toAyah ?? 7, result: "PASS", kind: "HIZB", attemptNo: 1, pageErrors: { create: { pageNo: 2, errorType: "WORD", surah: 2, ayah: 3 } } } });
  for (const [i, template] of (["SUB_STAGE", "MAIN_STAGE"] as const).entries())
    await db.certificate.create({ data: { studentId: id("s-student"), template, isExcellent: i === 0, stageId: i ? main.id : subs[0]!.id, issuedAt: ago(4), verifyToken: `${id("cert")}-${i}` } });
  await db.hasadCase.create({ data: { studentId: id("s-student"), kind: "HIZB", refId: subs[2]!.id, hizbIds: [subs[2]!.id], dueAt: ago(1) } });

  // الطلبات والاعتمادات
  for (const [i, status] of (["PENDING", "WAITLISTED", "REJECTED"] as const).entries())
    await db.application.create({ data: { nameAsInId: `Demo applicant ${i}`, nationalIdEnc: "x", nationalityId: nationality.id, birthDate: new Date("2014-01-01"), gender: "MALE", guardianPhone: "966599000088", guardianGender: "MALE", guardianRelationId: relation.id, emergencyName: "Demo contact", emergencyPhone: "966599000077", emergencyRelationId: relation.id, priorHifzJuz: 2, status } });
  const propose = (kind: "SUBSTAGE_TRANSITION" | "GRADUATION" | "ABSENCE_EXCUSE" | "TRACK_PROMOTION" | "PLACEMENT_DECISION" | "GUARDIAN_UNLINK" | "ATTENDANCE_UNLOCK", payload: object) =>
    db.approval.create({ data: { kind, subjectType: "Student", subjectId: id("s-student"), proposedBy: id("teacher"), payload: payload as never } });
  await propose("SUBSTAGE_TRANSITION", { studentId: id("s-student"), fromStageId: subs[2]!.id });
  await propose("TRACK_PROMOTION", { studentId: id("s-student"), toTrackId: track.id });
  await propose("ABSENCE_EXCUSE", { studentId: id("s-student"), date: ago(2).toISOString().slice(0, 10), reason: "Travel" });
  await propose("ATTENDANCE_UNLOCK", { circleId: circle.id, date: ago(2).toISOString().slice(0, 10), reason: "Late upload" });

  // النقاط والبيدر والأحداث
  const item = await db.pointItem.create({ data: { nameAr: "Demo item", value: 5, grantSource: "TEACHER", limitCount: 1, limitPeriod: "DAY" } });
  const auto = await db.pointItem.create({ data: { nameAr: "Demo auto item", value: 3, grantSource: "AUTO" } });
  await db.autoGrantRule.create({ data: { pointItemId: auto.id, eventType: "ATTENDANCE_PRESENT" } });
  for (const who of ["s-student", "s-hafiz", "s-arif"])
    for (const [n, note] of [null, "جَنْي: Demo fruit", "تسجيل في حدث"].entries())
      await db.pointTransaction.create({ data: { studentId: id(who), pointItemId: n ? auto.id : item.id, amount: n ? -3 : 500, grantSource: "ADMIN", grantedByUserId: id("super"), note } });
  const cat = await db.marketItemCategory.create({ data: { nameAr: "Demo category" } });
  const fruit = await db.marketItem.create({ data: { nameAr: "Demo fruit", pricePoints: 10, stock: 3, categoryId: cat.id } });
  await db.marketItem.create({ data: { nameAr: "Demo proposed fruit", pricePoints: 20, approvalStatus: "PENDING", addedByUserId: id("guardian"), donorGuardianId: id("guardian"), proposedPricePoints: 20, targetStudentId: id("s-student") } });
  await db.marketItem.create({ data: { nameAr: "Demo ball", pricePoints: 0, stock: 2 } });
  await db.marketItem.create({ data: { nameAr: "Demo watch", priceRiyal: 90, pricePoints: 250, stock: 2, scope: "MUDDAKIR" } });
  await db.marketItem.create({ data: { nameAr: "Demo refused gift", pricePoints: 0, approvalStatus: "REJECTED", rejectReason: "Demo reason", addedByUserId: id("guardian"), donorGuardianId: id("guardian") } });
  for (const [n, status] of (["PENDING", "APPROVED", "REJECTED"] as const).entries())
    for (const who of ["s-student", "s-hafiz"])
      await db.giftSuggestion.create({ data: { studentId: id(who), nameAr: `Demo wish ${n}`, reason: "Demo why", status, ...(n ? { decisionReason: "Demo answer", decidedAt: ago(1), decidedById: id("super") } : {}) } });
  await db.purchaseRequest.create({ data: { studentId: id("s-student"), marketItemId: fruit.id, pricePaid: 10 } });
  await db.purchase.create({ data: { studentId: id("s-student"), marketItemId: fruit.id, pricePaid: 10, sellerUserId: id("seller") } });
  const event = await db.marketItem.create({ data: { nameAr: "Demo trip", pricePoints: 0, itemType: "EVENT" } });
  const meta = await db.eventMeta.create({ data: { marketItemId: event.id, scope: "CIRCLES", place: "Demo place", departureAt: ago(-10), returnAt: ago(-11), capacity: 30, consentDeadline: ago(-8), consentText: "Demo terms", publishedAt: ago(1), createdByUserId: id("super"), program: [{ time: "08:00", icon: "🚌", titleAr: "Demo start" }] } });
  await db.eventConsent.create({ data: { eventMetaId: meta.id, studentId: id("s-student"), guardianUserId: id("guardian"), decision: "APPROVED", emergencyPhone: "966599000066", acceptedTerms: true } });

  // المتابعة والرسائل والملاحظات والسلّة
  await db.guardianMessage.create({ data: { studentId: id("s-student"), kind: "WEEKLY", refDate: ago(2), subject: "Demo weekly", body: "Demo message" } });
  for (const [i, category] of (["BEHAVIOR", "HIFZ", "ABSENCE", "EXCELLENCE", "OTHER"] as const).entries())
    await db.studentNote.create({ data: { studentId: id("s-student"), circleId: circle.id, authorId: id("teacher"), category, body: "Demo note", status: i ? "NEW" : "SENT_TO_GUARDIAN", guardianBody: i ? null : "Demo note" } });
  const talk = await db.conversation.create({ data: { subject: "Demo subject" } });
  await db.conversationMember.createMany({ data: ["super", "teacher"].map((u) => ({ conversationId: talk.id, userId: id(u) })) });
  await db.message.create({ data: { conversationId: talk.id, senderId: id("teacher"), body: "Demo hello" } });
  await db.circle.create({ data: { nameAr: "Demo deleted", timeSlot: "ASR", gender: "MALE", deletedAt: ago(1), deletedById: id("super") } });
  await db.circleSubstitute.create({ data: { circleId: circle.id, teacherId: id("teacher"), substituteId: id("super"), startsOn: ago(-2), endsOn: ago(-4), createdBy: id("super") } });

  // مدّكر
  await db.muddakirProfile.create({ data: { studentId: id("s-hafiz"), track: 1, pendingTrack: 2, fromNas: false } });
  await db.muddakirSupervision.create({ data: { studentId: id("s-hafiz"), supervisorId: id("msupervisor") } });
  for (let p = 1; p <= 12; p++) await db.muddakirFace.create({ data: { studentId: id("s-hafiz"), page: p, state: p < 6 ? "IN_REVIEW" : p < 9 ? "HEARD" : "IN_RIBAT", weak: p === 7, firstMemorizedOn: ago(20 - p), reviewEnteredOn: p < 6 ? ago(5) : null } });
  for (const [i, status] of (["COMPLETE", "SHORTFALL", "EXCUSED", "MADE_UP"] as const).entries())
    await db.muddakirDay.create({ data: { studentId: id("s-hafiz"), dayDate: ago(i + 1), status, newFromPage: 10, newToPage: 10, excuseReason: status === "EXCUSED" ? "ILLNESS" : null, completedAt: status === "COMPLETE" ? ago(i) : null } });
  await db.muddakirError.create({ data: { studentId: id("s-hafiz"), page: 3, lineNo: 4, source: "REVIEW", openedOn: ago(4) } });
  await db.muddakirAdminRequest.create({ data: { type: "SET_MODE", payload: { studentId: id("s-hafiz"), mode: "REVIEW_ONLY" }, studentId: id("s-hafiz"), requestedBy: id("madmin") } });
  await db.muddakirPledge.create({ data: { id: id("pledge"), studentId: id("s-hafiz"), kind: "HASAD", ref: id("pledge"), name: "Demo Hafiz", text: "Demo pledge", locale: "en", strokes: [[100, 200, 400, 300, 800, 150]], signedBy: id("s-hafiz") } });
  const badges = await db.badgeDefinition.findMany({ take: 6 });
  for (const b of badges) await db.badgeGrant.create({ data: { studentId: id("s-hafiz"), badgeDefId: b.id, sourceEvent: "SEED" } });

  await db.homeTv.create({ data: { tokenHash: "demo", pairHash: "demo", pairUntil: ago(1), label: "LG TV", guardianId: id("guardian"), studentId: id("s-student"), linkedAt: ago(2), lastSeenAt: ago(1) } });
  await db.displayImage.createMany({ data: [
    { slot: "DEFAULT", imageUrl: "/brand/hero-rehal.webp", createdBy: id("super"), prayers: ["ASR"] },
    { slot: "AD", year: 1448, textAr: "Demo notice", everyN: 3, startsOn: ago(3), endsOn: ago(0), createdBy: id("super") },
  ] });
  return { ...params, ...(await found(db)) };
}

/** معرّفات الصفحات ذات المعامل. */
async function found(db: PrismaClient): Promise<Record<string, string>> {
  const fruit = await db.marketItem.findFirstOrThrow({ where: { nameAr: "Demo fruit" } });
  const trip = await db.eventMeta.findFirstOrThrow({ where: { place: "Demo place" } });
  const item = await db.pointItem.findFirstOrThrow({ where: { nameAr: "Demo item" } });
  return {
    "/admin/circles/[id]": id("circle"), "/admin/circles/[id]/edit": id("circle"), "/admin/circles/[id]/weakness": id("circle"),
    "/admin/economy/[id]/edit": item.id, "/admin/events/[id]/bus-list": trip.id, "/admin/market/[id]/edit": fruit.id, "/market/[id]": fruit.id,
    "/admin/programs/[key]/settings": "MARAQI", "/admin/students/[id]/placement": id("s-student"), "/admin/students/[id]/weakness": id("s-student"),
    "/muddakir/pledge/[id]": id("pledge"), "/mushaf/[page]": "3", "/verify/[token]": `${id("cert")}-0`,
  };
}
