import { AttendanceStatus, Role, StudentState } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { setTestClassDays } from "@/lib/circle-days";
import { getAdminHome } from "../admin-home";
import { getDashboardData } from "../dashboard";
import { markFollowed, undoFollowed } from "../follow-up-done";
import { getJourneyProfile } from "../student-journey";
import { createCircle, createGuardianRelation, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeAll(() => setTestClassDays([]));
beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const on = (d: string) => new Date(`2026-05-${d}T15:00:00Z`);
const at = (d: string) => new Date(`2026-05-${d}T00:00:00Z`);
const { PRESENT, ABSENT_UNEXCUSED: ABSENT } = AttendanceStatus;

async function scaffold() {
  const manager = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] });
  const circle = await createCircle(prisma);
  const { student } = await createStudent(prisma);
  await prisma.student.update({ where: { id: student.id }, data: { state: StudentState.IN_QAIDAH } });
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, startedAt: at("01") } });
  const guardian = await createUser(prisma, { roles: [Role.GUARDIAN] });
  const link = await prisma.guardianLink.create({ data: { guardianId: guardian.id, studentId: student.id, relationId: (await createGuardianRelation(prisma)).id } });
  const attend = async (days: Record<string, AttendanceStatus>) => {
    for (const [d, status] of Object.entries(days)) await prisma.attendance.create({ data: { studentId: student.id, circleId: circle.id, date: at(d), status, recordedBy: manager.id } });
  };
  /** صفّه في الرئيسيّة، وهو نفسه في المتابعة. */
  const row = async (d: string) => {
    const home = await getAdminHome(manager, on(d), prisma);
    const mine = home.followUp.find((f) => f.studentId === student.id);
    const board = (await getDashboardData(manager.roles, manager.id, on(d), prisma)).followUp.find((f) => f.studentId === student.id);
    expect(board?.followed).toEqual(mine?.followed);
    expect(home.followUpTotal).toBe(mine ? 1 : 0);
    return mine;
  };
  const mark = (d: string, note?: string) => markFollowed(manager, { studentId: student.id, note }, prisma, on(d));
  return { manager, circle, student, link, attend, row, mark };
}

describe("«تمت المتابعة»", () => {
  it("يختفي وينقص العدد، والتراجع يعيده، ولا يُحذف شيء", async () => {
    const s = await scaffold();
    await s.attend({ "11": ABSENT, "12": ABSENT });
    expect(await s.row("13")).toMatchObject({ code: "ABSENT_CONSECUTIVE", followed: null });
    const { id } = await s.mark("13", " اتّصلنا ");
    expect(await s.row("13")).toBeUndefined();
    expect((await getJourneyProfile(s.manager, s.student.id, prisma, on("13"))).followUps).toEqual([{ id, on: "2026-05-13", by: s.manager.nameAsInId, note: "اتّصلنا", reasons: ["ABSENT_CONSECUTIVE"] }]);
    await undoFollowed(s.manager, id, prisma, on("13"));
    expect(await s.row("13")).toMatchObject({ followed: null });
    expect((await getJourneyProfile(s.manager, s.student.id, prisma, on("13"))).followUps).toEqual([]);
    expect(await prisma.followUpDone.count()).toBe(1);
    await expect(undoFollowed(s.manager, id, prisma, on("13"))).rejects.toMatchObject({ key: "followUpGone" });
  });

  it("حضر ثمّ غاب من جديد ⟵ يعود ومعه متابعته السابقة", async () => {
    const s = await scaffold();
    await s.attend({ "11": ABSENT, "12": ABSENT });
    await s.mark("12", "وعد بالحضور");
    await s.attend({ "13": PRESENT, "14": ABSENT });
    expect(await s.row("14")).toBeUndefined(); // يومٌ واحد ليس سبباً
    await s.attend({ "17": ABSENT });
    expect(await s.row("17")).toMatchObject({ days: 2, followed: { on: "2026-05-12", by: s.manager.nameAsInId, note: "وعد بالحضور", same: true } });
  });

  it("استمرّ الغياب: لا يعود قبل خمسة أيّام حلقات (بلا جمعةٍ وسبت وإجازة)", async () => {
    const s = await scaffold();
    await prisma.annualHoliday.create({ data: { nameAr: "إجازة", startsOn: at("18"), endsOn: at("18"), createdBy: s.manager.id } });
    await s.attend({ "11": ABSENT, "12": ABSENT });
    await s.mark("12");
    await s.attend({ "13": ABSENT, "14": ABSENT, "17": ABSENT, "19": ABSENT, "20": ABSENT });
    expect(await s.row("20")).toBeUndefined(); // ١٣ و١٤ و١٧ و١٩
    expect(await s.row("21")).toMatchObject({ days: 7, followed: { on: "2026-05-12", note: null, same: true } });
    // متابعةٌ ثانية تبدأ العدّ من جديد.
    await s.mark("21");
    expect(await s.row("24")).toBeUndefined();
  });

  it("ظهر له سببٌ آخر ⟵ يعود", async () => {
    const s = await scaffold();
    await s.attend({ "11": ABSENT, "12": ABSENT });
    await s.mark("12");
    await prisma.guardianLink.delete({ where: { id: s.link.id } });
    expect(await s.row("13")).toMatchObject({ code: "ABSENT_CONSECUTIVE", followed: { same: true } });
    await s.attend({ "13": PRESENT });
    expect(await s.row("14")).toMatchObject({ code: "NO_GUARDIAN", followed: { same: false } });
  });

  it("المقطع المتكرّر: أتقن بعد المتابعة ثمّ تعثّر من جديد ⟵ يعود", async () => {
    const s = await scaffold();
    const hifz = (d: string, mastered: boolean) => prisma.dailySession.create({ data: { studentId: s.student.id, circleId: s.circle.id, date: at(d), hifzFromSurah: 78, hifzFromAyah: 1, hifzMastered: mastered, hifzAttempts: 3 } });
    await hifz("10", false); await hifz("11", false);
    expect(await s.row("11")).toMatchObject({ code: "REPEATED_SECTION" });
    await s.mark("11");
    await hifz("12", false);
    expect(await s.row("12")).toBeUndefined();
    await hifz("13", true); await hifz("14", false);
    expect(await s.row("14")).toMatchObject({ code: "REPEATED_SECTION", followed: { on: "2026-05-11" } });
  });

  it("من ينتظر اختبار القراءة: يُتابع كذلك، والإدارة وحدها", async () => {
    const s = await scaffold();
    const { student } = await createStudent(prisma);
    await prisma.student.update({ where: { id: student.id }, data: { state: StudentState.AWAITING_READING_TEST } });
    const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
    await expect(markFollowed(teacher, { studentId: student.id }, prisma, on("13"))).rejects.toMatchObject({ key: "studentOutOfScope" });
    await markFollowed(s.manager, { studentId: student.id }, prisma, on("13"));
    expect((await getAdminHome(s.manager, on("13"), prisma)).followUpTotal).toBe(0);
  });

  it("المعلّم لطلاب حلقته وحدهم، ولا يتراجع عن متابعة غيره، ومن ليس في القائمة لا يُسجَّل", async () => {
    const s = await scaffold();
    await expect(s.mark("13")).rejects.toMatchObject({ key: "followUpGone" });
    await s.attend({ "11": ABSENT, "12": ABSENT });
    const mine = await createUser(prisma, { roles: [Role.TEACHER] }), other = await createUser(prisma, { roles: [Role.TEACHER] });
    await prisma.circleTeacher.create({ data: { circleId: s.circle.id, teacherId: mine.id } });
    for (const x of [other, await createUser(prisma, { roles: [Role.DONOR] })]) {
      await expect(markFollowed(x, { studentId: s.student.id }, prisma, on("13"))).rejects.toMatchObject({ key: "studentOutOfScope" });
    }
    const { id } = await s.mark("13");
    await expect(undoFollowed(mine, id, prisma)).rejects.toMatchObject({ key: "followUpGone" });
    const own = await markFollowed(mine, { studentId: s.student.id }, prisma, on("13"));
    await undoFollowed(mine, own.id, prisma);
    await expect(markFollowed(mine, { studentId: s.student.id, note: "x".repeat(501) }, prisma, on("13"))).rejects.toMatchObject({ key: "invalidInput" });
  });
});
