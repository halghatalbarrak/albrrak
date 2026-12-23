import { AttendanceStatus, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { recordSession } from "../attendance";
import { approveAttendanceDay } from "../attendance-lock";
import { getAdminHome } from "../admin-home";
import { getUploadDeadlineSettings, getUploadTable, setUploadDeadlineSettings } from "../upload-log";
import { AuthorizationError, ValidationError } from "../errors";
import { prisma, resetDb } from "../testing/helpers";
import { createProgram, createStudent, createUser } from "../testing/factories";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const DAY = "2026-05-10"; // الأحد
const NEXT = "2026-05-11";
const VIEWER = { id: "viewer", roles: [Role.TECH_ADMIN] };
const NOON = new Date(`${DAY}T10:00:00Z`);

async function scaffold() {
  const program = await createProgram(prisma, ProgramKey.QAIDAH_MADANIYYAH);
  const circle = await prisma.circle.create({ data: { nameAr: "حلقة تجريبية", timeSlot: "ASR", gender: "MALE", programId: program.id } });
  const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
  await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: teacher.id, startedAt: new Date("2026-01-01T00:00:00Z") } });
  const manager = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] });
  const { student } = await createStudent(prisma);
  await prisma.student.update({ where: { id: student.id }, data: { state: "IN_QAIDAH" } });
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: program.id } });
  return { circle: { id: circle.id, nameAr: circle.nameAr, teacherName: "—", timeSlot: circle.timeSlot }, teacher, manager, student };
}

describe("جدول رفع المعلّمين", () => {
  it("وقت الاعتماد يحكم: قبل الموعد ✓ وبعده متأخر، والأوّل يغلب", async () => {
    const { circle, teacher } = await scaffold();
    const approveAt = async (date: string, at: string) => {
      await approveAttendanceDay(circle.id, date, teacher.id, prisma, new Date(at));
      await prisma.event.updateMany({ where: { subjectId: `${circle.id}:${date}`, createdAt: { gt: new Date("2026-05-20T00:00:00Z") } }, data: { createdAt: new Date(at) } });
    };
    await approveAt(DAY, `${DAY}T15:00:00Z`); // ٦:٠٠م، والموعد ٦:٣٠م
    await approveAt(DAY, `${DAY}T19:00:00Z`); // اعتمادٌ ثانٍ لا يغيّر الأوّل
    await approveAt(NEXT, `${NEXT}T16:00:00Z`); // ٧:٠٠م
    const [row] = await getUploadTable([circle], [DAY, NEXT, "2026-05-12"], new Date("2026-05-13T10:00:00Z"), prisma);
    expect(row.cells.map((c) => c.status)).toEqual(["ok", "late", "miss"]);
    expect(row).toMatchObject({ uploaded: 2, due: 3, late: 1, missed: 1, pct: 67 });
  });

  it("حضورٌ بلا وقتٍ محفوظ ⟵ untimed لا تخمين", async () => {
    const { circle, teacher, student } = await scaffold();
    await prisma.attendance.create({ data: { studentId: student.id, circleId: circle.id, date: new Date(`${DAY}T00:00:00Z`), status: AttendanceStatus.PRESENT, recordedBy: teacher.id } });
    const [row] = await getUploadTable([circle], [DAY], new Date(`${NEXT}T10:00:00Z`), prisma);
    expect(row.cells[0]).toMatchObject({ status: "untimed", uploadedAt: null });
  });

  it("الموعد يضبطه المدير وحده، بأوقاتٍ صحيحة", async () => {
    const { teacher, manager, circle } = await scaffold();
    await expect(setUploadDeadlineSettings(teacher.id, { delayMinutes: 5 }, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(setUploadDeadlineSettings(manager.id, { slotEnds: { ASR: "25:00" } }, prisma)).rejects.toBeInstanceOf(ValidationError);
    await setUploadDeadlineSettings(manager.id, { delayMinutes: 30, circleEnds: { [circle.id]: "16:00" } }, prisma);
    expect(await getUploadDeadlineSettings(prisma)).toMatchObject({ delayMinutes: 30, slotEnds: { ASR: "17:30" }, circleEnds: { [circle.id]: "16:00" } });
    await setUploadDeadlineSettings(manager.id, { circleEnds: { [circle.id]: null } }, prisma);
    expect((await getUploadDeadlineSettings(prisma)).circleEnds).toEqual({});
  });
});

describe("رئيسيّة الإدارة", () => {
  it("تعمل على قاعدةٍ فارغة", async () => {
    const home = await getAdminHome(VIEWER, NOON, prisma);
    expect(home.kpis).toMatchObject({ students: 0, attendancePct: null });
    expect(home.uploads).toEqual([]);
  });

  it("تعدّ الحاضر، والحلقات التي لم ترفع", async () => {
    const { circle, teacher, student } = await scaffold();
    expect((await getAdminHome(VIEWER, NOON, prisma)).kpis.notUploaded).toHaveLength(1);
    await recordSession({ circleId: circle.id, date: DAY, exceptions: [], recorderId: teacher.id, now: NOON }, prisma);
    const home = await getAdminHome(VIEWER, NOON, prisma);
    expect(home.kpis).toMatchObject({ students: 1, present: 1, attendancePct: 100, notUploaded: [] });
    expect(home.circles[0]).toMatchObject({ id: circle.id, present: 1, total: 1 });
    expect(home.followUp.map((f) => f.studentId)).toContain(student.id);
  });
});
