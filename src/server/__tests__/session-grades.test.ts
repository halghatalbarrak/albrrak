import { AttendanceStatus as A, AutoEventType, PointGrantSource, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { POST as mark } from "@/app/api/circles/[id]/mark-attendance/route";
import { POST as session } from "@/app/api/students/[id]/session/route";
import { markStudentAttendance, recordSession } from "../attendance";
import { recordMurajaah, recordTarseekh, setRecitationGrade } from "../daily-session";
import { createPointItem, getBalance } from "../economy";
import { getUnifiedBoard } from "../unified-session";
import { mintJwt } from "../testing/auth";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";
import { openPastAttendanceDays, prisma, resetDb } from "../testing/helpers";

// درجة الترسيخ والمراجعة ودقائق التأخّر: اختياريّة، بلا أثرٍ في النقاط، ولمن يملك الرصد وحده.

beforeEach(async () => { await resetDb(); await openPastAttendanceDays(); });
afterAll(() => prisma.$disconnect());

const DATE = "2026-05-10";
let seq = 0;
async function teacher(circleId?: string) {
  const authId = `authsub-grades-${++seq}`;
  const user = await createUser(prisma, { roles: [Role.TEACHER], authId, isActive: true });
  if (circleId) await prisma.circleTeacher.create({ data: { circleId, teacherId: user.id } });
  return { id: user.id, jwt: await mintJwt(authId) };
}
async function scaffold() {
  const program = await createProgram(prisma, ProgramKey.MARAQI);
  const circle = await createCircle(prisma, program.id);
  const { student } = await createStudent(prisma);
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: program.id } });
  const own = await teacher(circle.id);
  return {
    circle, id: student.id, own,
    row: async () => (await getUnifiedBoard(own.id, circle.id, DATE, prisma)).students[0],
    grade: (task: "tarseekh" | "murajaah", grade: "EXCELLENT" | "GOOD" | "WEAK" | null) => setRecitationGrade({ studentId: student.id, date: DATE, task, grade, actorId: own.id }, prisma),
    attend: (status: A, lateMinutes?: number | null) => markStudentAttendance({ circleId: circle.id, studentId: student.id, status, lateMinutes, date: DATE, recorderId: own.id }, prisma),
  };
}
const request = (jwt: string, body: object) => new Request("http://x/api", { method: "POST", headers: { authorization: `Bearer ${jwt}` }, body: JSON.stringify(body) });

describe("الدرجة", () => {
  it("اختياريّة، ومع «تمّ» وحدها، وتُمسح بـnull أو بـ«لم يتمّ»", async () => {
    const s = await scaffold();
    await expect(s.grade("tarseekh", "GOOD")).rejects.toThrow(/تمّ/);
    await recordTarseekh({ studentId: s.id, date: DATE, done: true, actorId: s.own.id }, prisma);
    await recordMurajaah({ studentId: s.id, date: DATE, count: 2, actorId: s.own.id }, prisma);
    expect(await s.row()).toMatchObject({ tarseekhDone: true, tarseekhGrade: null, murajaahGrade: null });

    await s.grade("tarseekh", "EXCELLENT"); await s.grade("murajaah", "WEAK");
    await recordTarseekh({ studentId: s.id, date: DATE, done: true, actorId: s.own.id }, prisma); // إعادة «تمّ» لا تمسحها
    expect(await s.row()).toMatchObject({ tarseekhGrade: "EXCELLENT", murajaahGrade: "WEAK" });

    await s.grade("tarseekh", null);
    await recordMurajaah({ studentId: s.id, date: DATE, count: 0, actorId: s.own.id }, prisma);
    expect(await s.row()).toMatchObject({ tarseekhDone: true, tarseekhGrade: null, murajaahDone: false, murajaahGrade: null });
  });

  it("لا تغيّر النقاط، ومعلّمٌ ليس الطالب في حلقته يُمنع، والقيمة الغريبة تُرفض", async () => {
    const s = await scaffold();
    const admin = await createUser(prisma, { roles: [Role.SUPER_ADMIN] });
    await createPointItem(admin.id, { nameAr: "ترسيخ", value: 5, grantSource: PointGrantSource.AUTO, eventType: AutoEventType.TARSEEKH_DONE });
    await recordTarseekh({ studentId: s.id, date: DATE, done: true, actorId: s.own.id }, prisma);
    const post = async (jwt: string, grade: unknown) => (await session(request(jwt, { kind: "grade", task: "tarseekh", grade, date: DATE }), { params: Promise.resolve({ id: s.id }) })).status;
    expect(await post((await teacher()).jwt, "WEAK")).toBe(403);
    expect(await post(s.own.jwt, "PERFECT")).toBe(400);
    expect(await post(s.own.jwt, "WEAK")).toBe(201);
    expect((await s.row()).tarseekhGrade).toBe("WEAK");
    expect(await getBalance(s.id, prisma)).toBe(5);
  });
});

describe("دقائق التأخّر", () => {
  it("اختياريّة، ومع «متأخّر» وحدها، وتغيير الحالة يمسحها، وإعادة رفع الحلقة لا تمسّها", async () => {
    const s = await scaffold();
    await s.attend(A.LATE);
    expect(await s.row()).toMatchObject({ attendanceStatus: "LATE", lateMinutes: null });
    await s.attend(A.LATE, 15);
    await s.attend(A.LATE);
    await recordSession({ circleId: s.circle.id, date: DATE, exceptions: [{ studentId: s.id, status: A.LATE }], recorderId: s.own.id }, prisma);
    expect((await s.row()).lateMinutes).toBe(15);
    await s.attend(A.LATE, null);
    expect((await s.row()).lateMinutes).toBeNull();
    await s.attend(A.LATE, 30);
    await s.attend(A.PRESENT);
    expect(await s.row()).toMatchObject({ attendanceStatus: "PRESENT", lateMinutes: null });
    await expect(s.attend(A.PRESENT, 5)).rejects.toThrow();
    await expect(s.attend(A.LATE, 7)).rejects.toThrow();
  });

  it("في المسار: معلّم حلقةٍ أخرى يُمنع", async () => {
    const s = await scaffold();
    const post = async (jwt: string, lateMinutes: unknown) => (await mark(request(jwt, { studentId: s.id, status: "LATE", date: DATE, lateMinutes }), { params: Promise.resolve({ id: s.circle.id }) })).status;
    expect(await post((await teacher()).jwt, 5)).toBe(403);
    expect(await post(s.own.jwt, "5")).toBe(400);
    expect(await post(s.own.jwt, 5)).toBe(201);
    expect((await s.row()).lateMinutes).toBe(5);
  });
});
