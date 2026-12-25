import { AttendanceStatus, GuardianLinkStatus, NoteCategory, PointGrantSource, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as journey } from "@/app/api/students/[id]/journey/route";
import { GET as childRecord } from "@/app/api/guardian/children/[studentId]/record/route";
import { GET as myRecord } from "@/app/api/me/record/route";
import { GET as list } from "@/app/api/student-journey/route";
import { getChildMonth, getJourneyMonth, getJourneyProfile, getMyMonth, listJourneyStudents } from "../student-journey";
import { mintJwt } from "../testing/auth";
import { createCircle, createGuardianRelation, createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

// تقرير مسيرة الطالب: من يراه، وأنّ الناقص يبقى null ولا يُخمَّن، وملخّص الشهر الهجريّ.

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const NOW = new Date("2026-05-14T09:00:00Z"); // خميس
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
let seq = 0;
async function actor(roles: Role[]) {
  const authId = `authsub-journey-${++seq}`;
  return { user: await createUser(prisma, { roles, authId, isActive: true }), jwt: await mintJwt(authId) };
}

async function scaffold() {
  const program = await createProgram(prisma, ProgramKey.MARAQI);
  const [circle, otherCircle] = [await createCircle(prisma, program.id), await createCircle(prisma, program.id)];
  const [own, other, manager] = [await actor([Role.TEACHER]), await actor([Role.TEACHER]), await actor([Role.CIRCLE_MANAGER])];
  await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: own.user.id } });
  await prisma.circleTeacher.create({ data: { circleId: otherCircle.id, teacherId: other.user.id } });
  const { student, user } = await createStudent(prisma);
  await prisma.user.update({ where: { id: user.id }, data: { nationalId: "1000000008" } });
  // حلقةٌ سابقة، ثمّ انقطاعٌ، ثمّ حلقته الحاليّة من الأحد ١٠ مايو.
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: otherCircle.id, programId: program.id, startedAt: d("2026-02-01"), endedAt: d("2026-03-01") } });
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: program.id, startedAt: d("2026-05-10") } });
  const as = (a: typeof own) => ({ id: a.user.id, roles: a.user.roles });
  return { circle, student, user, own, other, manager, as };
}

const call = async (jwt: string, id: string, query = "") =>
  journey(new Request(`http://x/api${query}`, { headers: { authorization: `Bearer ${jwt}` } }), { params: Promise.resolve({ id }) });

describe("من يرى", () => {
  it("معلّم حلقته والمدير 200، ومعلّم حلقته السابقة وغيره 403، للملفّ والشهر", async () => {
    const s = await scaffold();
    const outsiders = [s.other.jwt, (await actor([Role.STUDENT])).jwt, (await actor([Role.GUARDIAN])).jwt, (await actor([Role.RECITER])).jwt];
    for (const q of ["", "?month="]) {
      for (const jwt of outsiders) expect((await call(jwt, s.student.id, q)).status).toBe(403);
      for (const jwt of [s.own.jwt, s.manager.jwt]) expect((await call(jwt, s.student.id, q)).status).toBe(200);
    }
  });

  it("معلّمٌ هو وليُّ طالبٍ في حلقة غيره لا يفتح ملفّه من هنا", async () => {
    const s = await scaffold();
    const relation = await createGuardianRelation(prisma);
    await prisma.guardianLink.create({ data: { studentId: s.student.id, guardianId: s.other.user.id, relationId: relation.id, status: GuardianLinkStatus.ACTIVE } });
    expect((await call(s.other.jwt, s.student.id)).status).toBe(403);
  });

  it("القائمة: المعلّم طلاب حلقته، والمدير الكلّ، والمحذوف لا يظهر", async () => {
    const s = await scaffold();
    expect(await listJourneyStudents(s.as(s.own), "circles")).toEqual([{ id: s.student.id, name: s.user.nameAsInId, circleId: s.circle.id, circleName: s.circle.nameAr }]);
    expect(await listJourneyStudents(s.as(s.other), "circles")).toEqual([]);
    expect(await listJourneyStudents(s.as(s.manager), "circles")).toHaveLength(1);
    expect((await list(new Request("http://x/api", { headers: { authorization: `Bearer ${(await actor([Role.STUDENT])).jwt}` } }))).status).toBe(403);
    await prisma.student.update({ where: { id: s.student.id }, data: { deletedAt: NOW } });
    expect(await listJourneyStudents(s.as(s.manager), "circles")).toEqual([]);
    expect((await call(s.own.jwt, s.student.id)).status).toBe(403);
  });

  it("رقم الهويّة لا يخرج في الملفّ ولا الشهر ولا القائمة", async () => {
    const s = await scaffold();
    const bodies = [await (await call(s.manager.jwt, s.student.id)).text(), await (await call(s.manager.jwt, s.student.id, "?month=")).text(), JSON.stringify(await listJourneyStudents(s.as(s.manager), "circles"))];
    for (const b of bodies) expect(b).not.toContain("1000000008");
  });
});

describe("الملفّ", () => {
  it("تاريخ التسجيل أوّل قيدٍ في المنصّة، وما لم يُسجَّل null أو فارغ", async () => {
    const s = await scaffold();
    const p = await getJourneyProfile(s.as(s.own), s.student.id, prisma, NOW);
    expect(p).toMatchObject({ joinedOn: "2026-02-01", circleName: s.circle.nameAr, teachers: [s.own.user.nameAsInId], program: "MARAQI", trackName: null, position: null, lesson: null, points: 0, notes: [], badges: [], hasad: [] });
  });

  it("النقاط صافيةً والملاحظات بكاتبها", async () => {
    const s = await scaffold();
    const item = await prisma.pointItem.create({ data: { nameAr: "بند", value: 5, grantSource: PointGrantSource.TEACHER } });
    await prisma.pointTransaction.createMany({ data: [5, 5, -3].map((amount) => ({ studentId: s.student.id, pointItemId: item.id, amount, grantSource: PointGrantSource.TEACHER })) });
    await prisma.studentNote.create({ data: { studentId: s.student.id, circleId: s.circle.id, authorId: s.own.user.id, category: NoteCategory.BEHAVIOR, body: "ملاحظة" } });
    const p = await getJourneyProfile(s.as(s.own), s.student.id, prisma, NOW);
    expect(p.points).toBe(7);
    expect(p.notes).toMatchObject([{ category: "BEHAVIOR", body: "ملاحظة", author: s.own.user.nameAsInId }]);
  });
});

describe("الشهر الهجريّ", () => {
  it("أيّام الحلقة منذ التحاقه بها، والناقص غير مسجّل، والملخّص يطابق الأيّام", async () => {
    const s = await scaffold();
    const base = { studentId: s.student.id, circleId: s.circle.id };
    await prisma.attendance.createMany({ data: [
      { ...base, date: d("2026-05-10"), status: AttendanceStatus.PRESENT, recordedBy: s.own.user.id },
      { ...base, date: d("2026-05-11"), status: AttendanceStatus.LATE, lateMinutes: 10, recordedBy: s.own.user.id },
      { ...base, date: d("2026-05-12"), status: AttendanceStatus.ABSENT_UNEXCUSED, recordedBy: s.own.user.id },
    ] });
    const session = await prisma.dailySession.create({ data: { ...base, date: d("2026-05-10"), hifzFromSurah: 2, hifzFromAyah: 1, hifzToSurah: 2, hifzToAyah: 5, hifzAttempts: 2, hifzMastered: true, tarseekhDone: true, tarseekhGrade: "EXCELLENT", murajaahDone: true, murajaahCount: 3 } });
    await prisma.dailySession.create({ data: { ...base, date: d("2026-05-11"), tarseekhDone: false } });
    await prisma.reviewError.create({ data: { sessionId: session.id, recordedBy: s.own.user.id, date: d("2026-05-11") } });

    const m = await getJourneyMonth(s.as(s.own), s.student.id, null, prisma, NOW);
    expect(m.days.map((x) => x.date)).toEqual(["2026-05-14", "2026-05-13", "2026-05-12", "2026-05-11", "2026-05-10"]);
    const [today, , absent, late, first] = m.days;
    expect(today).toMatchObject({ attendance: null, lateMinutes: null, lesson: null, tarseekh: null, tarseekhGrade: null, murajaah: null, murajaahGrade: null, errors: 0 });
    expect(absent).toMatchObject({ attendance: "ABSENT_UNEXCUSED", lesson: null });
    expect(late).toMatchObject({ attendance: "LATE", lateMinutes: 10, lesson: null, tarseekh: false, murajaah: null, errors: 1 });
    expect(first).toMatchObject({ attendance: "PRESENT", lesson: { mastered: true, range: [2, 1, 2, 5], attempts: 2 }, tarseekh: true, tarseekhGrade: "EXCELLENT", murajaah: { done: true, count: 3 }, murajaahGrade: null, errors: 0 });
    expect(m.summary).toEqual({ present: 1, late: 1, absent: 1, excused: 0, left: 0, unrecorded: 2, mastered: 1, notMastered: 0, tarseekh: 1, murajaah: 1, points: 0 });
    expect(m.next).toBeNull();
  });

  it("التنقّل: السابق ثمّ التالي يعيد إلى الشهر نفسه، والمستقبل يُردّ إلى الحاليّ، والفاسد يُرفض", async () => {
    const s = await scaffold();
    const get = (day: string | null) => getJourneyMonth(s.as(s.own), s.student.id, day, prisma, NOW);
    const now = await get(null);
    const before = await get(now.prev);
    expect(before.first < now.first).toBe(true);
    expect((await get(before.next)).first).toBe(now.first);
    expect((await get("2027-01-01")).first).toBe(now.first);
    expect((await call(s.own.jwt, s.student.id, "?month=abc")).status).toBe(400);
  });

  it("الجمعة والسبت والإجازة لا تظهر ولا تُعدّ وإن سُجّل فيها", async () => {
    const s = await scaffold();
    await prisma.annualHoliday.create({ data: { nameAr: "إجازة تجريبية", startsOn: d("2026-05-12"), endsOn: d("2026-05-13"), createdBy: s.manager.user.id } });
    const rows = ["2026-05-08", "2026-05-09", "2026-05-12", "2026-05-14"].map((x) => ({ studentId: s.student.id, circleId: s.circle.id, date: d(x), status: AttendanceStatus.ABSENT_UNEXCUSED, recordedBy: s.own.user.id }));
    await prisma.attendance.createMany({ data: rows });
    const m = await getJourneyMonth(s.as(s.own), s.student.id, null, prisma, NOW);
    expect(m.days.map((x) => x.date)).toEqual(["2026-05-14", "2026-05-11", "2026-05-10"]);
    expect(m.summary).toMatchObject({ absent: 1, unrecorded: 2 });
    expect(await prisma.attendance.count({ where: { studentId: s.student.id } })).toBe(4); // مخفيّةٌ لا محذوفة
  });
});

describe("السجلّ نفسه للطالب ووليّه", () => {
  async function recorded() {
    const s = await scaffold();
    const base = { studentId: s.student.id, circleId: s.circle.id, date: d("2026-05-10") };
    // يومٌ «غائب» وفيه ترسيخٌ ومراجعة: مسموحٌ (الحضور والتقييم مستقلّان)، فيُعرض كما سُجّل.
    await prisma.attendance.create({ data: { ...base, status: AttendanceStatus.ABSENT_UNEXCUSED, note: "ملاحظة الراصد", recordedBy: s.own.user.id } });
    const session = await prisma.dailySession.create({ data: { ...base, hifzFromSurah: 2, hifzFromAyah: 1, hifzToSurah: 2, hifzToAyah: 5, hifzMastered: true, tarseekhDone: true, tarseekhGrade: "WEAK", murajaahDone: true, murajaahCount: 3, murajaahGrade: "GOOD" } });
    await prisma.reviewError.create({ data: { sessionId: session.id, recordedBy: s.own.user.id, date: base.date } });
    const guardian = await actor([Role.GUARDIAN]);
    const relation = await createGuardianRelation(prisma);
    const link = await prisma.guardianLink.create({ data: { studentId: s.student.id, guardianId: guardian.user.id, relationId: relation.id, status: GuardianLinkStatus.ACTIVE } });
    return { ...s, guardian, link };
  }

  it("يطابق ما عند المعلّم، بلا ملاحظة الراصد ولا الدرجات ولا الأخطاء", async () => {
    const s = await recorded();
    const staff = await getJourneyMonth(s.as(s.own), s.student.id, null, prisma, NOW);
    const [mine, child] = [await getMyMonth(s.user.id, null, prisma, NOW), await getChildMonth(s.guardian.user.id, s.student.id, null, prisma, NOW)];
    expect(child).toEqual(mine);
    expect(child.summary).toEqual(staff.summary);
    expect(child.days.map((x) => [x.date, x.attendance])).toEqual(staff.days.map((x) => [x.date, x.attendance]));
    expect(staff.days.at(-1)).toMatchObject({ note: "ملاحظة الراصد", tarseekhGrade: "WEAK", murajaahGrade: "GOOD", errors: 1 });
    expect(child.days.at(-1)).toMatchObject({
      attendance: "ABSENT_UNEXCUSED", lesson: { mastered: true }, tarseekh: true, murajaah: { done: true, count: 3 },
      note: null, tarseekhGrade: null, murajaahGrade: null, errors: 0,
    });
  });

  it("الوليّ لابنه وحده، والطالب لنفسه، ومن لا سجلّ له null", async () => {
    const s = await recorded();
    const child = (jwt: string) => childRecord(new Request("http://x/api", { headers: { authorization: `Bearer ${jwt}` } }), { params: Promise.resolve({ studentId: s.student.id }) });
    expect((await child(s.guardian.jwt)).status).toBe(200);
    for (const a of [await actor([Role.GUARDIAN]), await actor([Role.STUDENT]), s.own]) expect((await child(a.jwt)).status).toBe(403);
    await prisma.guardianLink.update({ where: { id: s.link.id }, data: { status: GuardianLinkStatus.UNLINKED } });
    expect((await child(s.guardian.jwt)).status).toBe(403);

    const mine = await myRecord(new Request("http://x/api", { headers: { authorization: `Bearer ${s.own.jwt}` } }));
    expect([mine.status, await mine.json()]).toEqual([200, null]);
    expect((await myRecord(new Request("http://x/api"))).status).toBe(401);
  });
});
