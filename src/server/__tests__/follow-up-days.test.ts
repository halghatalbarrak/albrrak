import { AttendanceStatus, Gender, Role, StudentState } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { setTestClassDays } from "@/lib/circle-days";
import { getAdminHome } from "../admin-home";
import { createCircle, createGuardianRelation, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeAll(() => setTestClassDays([]));
beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const NOW = new Date("2026-05-13T15:00:00Z"); // الأربعاء
const at = (d: string) => new Date(`${d}T00:00:00Z`);
const { PRESENT, ABSENT_UNEXCUSED: ABSENT, PRE_EXCUSED } = AttendanceStatus;

async function scaffold(state: StudentState = StudentState.IN_QAIDAH) {
  const manager = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] });
  const circle = await createCircle(prisma);
  const { student, user } = await createStudent(prisma);
  await prisma.student.update({ where: { id: student.id }, data: { state } });
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, startedAt: at("2026-04-01") } });
  const attend = async (days: Record<string, AttendanceStatus>) => {
    for (const [d, status] of Object.entries(days)) await prisma.attendance.create({ data: { studentId: student.id, circleId: circle.id, date: at(d), status, recordedBy: manager.id } });
  };
  const guardian = async (phone: string | null) => {
    const g = await createUser(prisma, { roles: [Role.GUARDIAN] });
    await prisma.user.update({ where: { id: g.id }, data: { phone } });
    await prisma.guardianLink.create({ data: { guardianId: g.id, studentId: student.id, relationId: (await createGuardianRelation(prisma)).id } });
  };
  const row = async () => (await getAdminHome({ id: manager.id, roles: manager.roles }, NOW, prisma)).followUp.find((f) => f.studentId === student.id);
  return { student, user, circle, attend, guardian, row };
}

describe("أيّام المتابعة ورقم الوليّ", () => {
  it("الغياب من الأحدث: بلا جمعةٍ وسبت، ويتخطّى يوم الاستئذان، ويقف عند آخر حضور", async () => {
    const s = await scaffold();
    await s.guardian(null);
    await s.guardian("0500000001");
    // الجمعة والسبت (٨ و٩) سُجّلا خطأً
    await s.attend({ "2026-05-05": ABSENT, "2026-05-06": PRESENT, "2026-05-07": ABSENT, "2026-05-08": ABSENT, "2026-05-09": ABSENT, "2026-05-10": ABSENT, "2026-05-11": PRE_EXCUSED, "2026-05-12": ABSENT });
    expect(await s.row()).toMatchObject({ code: "ABSENT_CONSECUTIVE", days: 3, guardianPhone: "966500000001", hasGuardian: true, gender: Gender.MALE });
    // «اتصال»: أصحاب الأرقام الصالحة وحدهم، بالاسم والصلة
    expect((await s.row())!.call).toEqual([{ name: expect.any(String), relation: expect.any(String), phone: "0500000001" }]);
    await s.guardian("+966500000002");
    expect((await s.row())!.call.map((g) => g.phone).sort()).toEqual(["+966500000002", "0500000001"]);
  });

  it("من غاب قديماً ثم حضر لا يُعدّ متغيّباً، والعدد قد يجاوز سبعة أيّام", async () => {
    const back = await scaffold();
    await back.guardian("0500000001");
    await back.attend({ "2026-05-05": ABSENT, "2026-05-06": ABSENT, "2026-05-07": ABSENT, "2026-05-10": PRESENT });
    expect(await back.row()).toBeUndefined();

    const long = await scaffold();
    await long.guardian("123"); // ليس رقماً صالحاً لواتساب
    await long.attend(Object.fromEntries(["04-30", "05-03", "05-04", "05-05", "05-06", "05-07", "05-10", "05-11", "05-12"].map((d) => [`2026-${d}`, ABSENT])));
    expect(await long.row()).toMatchObject({ days: 9, guardianPhone: null, hasGuardian: true, call: [] });
  });

  it("بلا حفظٍ جديد: أيّام الحلقات منذ آخر حفظ، بلا إجازة ولا اليوم الجاري", async () => {
    const s = await scaffold(StudentState.IN_MARAQI);
    await s.guardian("0500000001");
    const track = await prisma.track.create({ data: { program: { create: { key: "MARAQI", nameAr: "مراقي" } }, nameAr: "مسار", linesPerDay: 5, ordinal: 1 } });
    await prisma.trackAssignment.create({ data: { studentId: s.student.id, trackId: track.id } });
    await prisma.dailySession.create({ data: { studentId: s.student.id, circleId: s.circle.id, date: at("2026-04-29"), hifzFromSurah: 78, hifzFromAyah: 1, hifzMastered: true } });
    await prisma.annualHoliday.create({ data: { nameAr: "إجازة", startsOn: at("2026-05-03"), endsOn: at("2026-05-03"), createdBy: s.user.id } });
    // ٣٠ أبريل، و٤–٧ و١٠–١٢ مايو
    expect(await s.row()).toMatchObject({ code: "NO_HIFZ_PROGRESS", days: 8 });
  });
});
