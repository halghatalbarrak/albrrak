import { Gender, MuddakirStaffRole, ProgramKey, Role, StudentState } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { getPlacementBoard, placeInCircle } from "../circle-placement";
import { changeStudentProgram, placeMaraqi } from "../placement-actions";
import { getPlacementView } from "../placement-view";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

async function scaffold() {
  const [maraqi, muddakir] = [await createProgram(prisma, ProgramKey.MARAQI), await createProgram(prisma, ProgramKey.MUDDAKIR)];
  const [mine, other] = [await createCircle(prisma), await createCircle(prisma)];
  const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
  await prisma.circleTeacher.create({ data: { circleId: mine.id, teacherId: teacher.id } });
  const manager = await createUser(prisma, { roles: [] });
  await prisma.muddakirStaff.create({ data: { userId: manager.id, role: MuddakirStaffRole.MANAGER, assignedBy: manager.id } });
  const student = async (state: StudentState) => {
    const { student: s } = await createStudent(prisma);
    await prisma.student.update({ where: { id: s.id }, data: { state } });
    return s.id;
  };
  const hafiz = async () => {
    const id = await student(StudentState.PENDING_ACCEPTANCE);
    await prisma.enrollment.create({ data: { studentId: id, programId: muddakir.id } });
    return id;
  };
  const place = (actorId: string, studentId: string, circleId: string) => placeInCircle({ actorId, studentId, circleId }, prisma);
  return { maraqi, muddakir, mine, other, teacher, manager, student, hafiz, place };
}
const DENIED = { key: "placementNotAllowed" };

describe("معلّم الحلقة", () => {
  it("يسكّن في حلقته وحدها، ويُسجَّل من سكّن ومتى", async () => {
    const s = await scaffold();
    const id = await s.student(StudentState.AWAITING_PACE_TEST);
    await expect(s.place(s.teacher.id, id, s.other.id)).rejects.toMatchObject(DENIED);
    await s.place(s.teacher.id, id, s.mine.id);
    expect(await prisma.enrollment.findMany({ where: { studentId: id } })).toMatchObject([{ circleId: s.mine.id, programId: s.maraqi.id, endedAt: null }]);
    expect((await prisma.student.findUniqueOrThrow({ where: { id } })).state).toBe(StudentState.AWAITING_PACE_TEST); // اختبار المقطع باقٍ
    const event = await prisma.event.findFirstOrThrow({ where: { type: "STUDENT_ENROLLED", subjectId: id } });
    expect(event).toMatchObject({ actorId: s.teacher.id, payload: { circleId: s.mine.id } });
    expect((await getPlacementBoard(s.teacher.id, prisma)).recent).toMatchObject([{ studentId: id, circleName: s.mine.nameAr, at: event.createdAt.toISOString() }]);
  });

  it("لا ينقل من حلقةٍ أخرى، ولا يسكّن قبل القبول أو اعتماد اختبار القراءة، ولا المفصول، ولا طالب مُدَّكِر", async () => {
    const s = await scaffold();
    const enrolled = await s.student(StudentState.IN_MARAQI);
    await prisma.enrollment.create({ data: { studentId: enrolled, circleId: s.other.id, programId: s.maraqi.id } });
    await expect(s.place(s.teacher.id, enrolled, s.mine.id)).rejects.toMatchObject({ key: "placementHasCircle" });
    for (const state of [StudentState.APPLIED, StudentState.PENDING_ACCEPTANCE, StudentState.AWAITING_READING_TEST, StudentState.WITHDRAWN]) {
      await expect(s.place(s.teacher.id, await s.student(state), s.mine.id)).rejects.toMatchObject({ key: "placementNotReady" });
    }
    await expect(s.place(s.teacher.id, await s.hafiz(), s.mine.id)).rejects.toMatchObject({ key: "muddakirSeparate" });
    expect(await prisma.enrollment.count({ where: { circleId: s.mine.id } })).toBe(0);
    expect((await getPlacementBoard(s.teacher.id, prisma)).waiting).toEqual([]);
  });

  it("لا يرى إلا الاسم والعمر والبرنامج وحلقاته", async () => {
    const s = await scaffold();
    const id = await s.student(StudentState.AWAITING_PACE_TEST);
    await prisma.user.updateMany({ where: { student: { id } }, data: { phone: "0555000111" } });
    const board = await getPlacementBoard(s.teacher.id, prisma);
    expect(board.waiting.map((x) => Object.keys(x).sort())).toEqual([["age", "gender", "name", "program", "studentId"]]);
    expect(board.circles.map((c) => c.id)).toEqual([s.mine.id]);
    expect(JSON.stringify(board)).not.toContain("0555000111");
  });

  it("يحدّد موضع طالبه أوّل مرّةٍ وحدها، بلا تغيير برنامجٍ ولا تاريخ، ولا يمسّ طالب غيره", async () => {
    const s = await scaffold();
    const [own, foreign] = [await s.student(StudentState.IN_MARAQI), await s.student(StudentState.IN_MARAQI)];
    for (const [id, circle] of [[own, s.mine.id], [foreign, s.other.id]]) await prisma.enrollment.create({ data: { studentId: id, circleId: circle, programId: s.maraqi.id } });
    expect((await getPlacementBoard(s.teacher.id, prisma)).position.map((x) => x.studentId)).toEqual([own]);
    expect(await getPlacementView(s.teacher.id, own, prisma)).toMatchObject({ full: false, programs: [], history: [] });
    const denied = { key: "placeChangeProgramAuthorized" };
    await expect(getPlacementView(s.teacher.id, foreign, prisma)).rejects.toMatchObject(denied);
    await expect(changeStudentProgram({ actorId: s.teacher.id, studentId: own, programId: s.muddakir.id }, prisma)).rejects.toMatchObject(denied);
    const at = (studentId: string) => placeMaraqi({ actorId: s.teacher.id, studentId, reachedSurah: 78, reachedAyah: 40 }, prisma);
    await expect(at(foreign)).rejects.toMatchObject(denied);
    await at(own);
    await expect(at(own)).rejects.toMatchObject(denied); // حُدّد مرّة
  });

  it("تسكينان معاً: واحدٌ ينفذ", async () => {
    const s = await scaffold();
    const second = await createUser(prisma, { roles: [Role.TEACHER] });
    await prisma.circleTeacher.create({ data: { circleId: s.other.id, teacherId: second.id } });
    const id = await s.student(StudentState.IN_MARAQI);
    const both = await Promise.allSettled([s.place(s.teacher.id, id, s.mine.id), s.place(second.id, id, s.other.id)]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await prisma.enrollment.count({ where: { studentId: id, endedAt: null } })).toBe(1);
  });

  it("حلقة البنات لا يُسكَّن فيها بنون", async () => {
    const s = await scaffold();
    await prisma.circle.update({ where: { id: s.mine.id }, data: { gender: Gender.FEMALE } });
    const id = await s.student(StudentState.IN_MARAQI);
    expect((await getPlacementBoard(s.teacher.id, prisma)).waiting).toEqual([]);
    await expect(s.place(s.teacher.id, id, s.mine.id)).rejects.toMatchObject({ key: "placementGender" });
  });
});

describe("مدير مُدَّكِر", () => {
  it("لا تسكين في مُدَّكِر: مديره لا يفتح الصفحة ولا يسكّن أحداً، والإدارة لا تسكّن حافظاً", async () => {
    const s = await scaffold();
    const [hafiz, maraqi] = [await s.hafiz(), await s.student(StudentState.IN_MARAQI)];
    const boss = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] });
    await expect(getPlacementBoard(s.manager.id, prisma)).rejects.toMatchObject(DENIED);
    expect((await getPlacementBoard(boss.id, prisma)).waiting.map((x) => x.studentId)).toEqual([maraqi]);
    await expect(s.place(s.manager.id, maraqi, s.mine.id)).rejects.toMatchObject(DENIED);
    await expect(s.place(s.manager.id, hafiz, s.other.id)).rejects.toMatchObject(DENIED);
    await expect(s.place(boss.id, hafiz, s.other.id)).rejects.toMatchObject({ key: "muddakirSeparate" });
    expect(await prisma.enrollment.findMany({ where: { studentId: hafiz } })).toMatchObject([{ circleId: null, programId: s.muddakir.id, endedAt: null }]);
  });
});

describe("غيرهم", () => {
  it("معلّمٌ بلا حلقة، وموظّف مُدَّكِر غير المدير، والوليّ: ممنوعون", async () => {
    const s = await scaffold();
    const id = await s.student(StudentState.IN_MARAQI);
    const people = [await createUser(prisma, { roles: [Role.TEACHER] }), await createUser(prisma, { roles: [Role.GUARDIAN] }), await createUser(prisma, { roles: [] })];
    await prisma.muddakirStaff.create({ data: { userId: people[2].id, role: MuddakirStaffRole.SUPERVISOR, assignedBy: s.manager.id } });
    for (const p of people) {
      await expect(getPlacementBoard(p.id, prisma)).rejects.toMatchObject(DENIED);
      await expect(s.place(p.id, id, s.mine.id)).rejects.toMatchObject(DENIED);
    }
    const boss = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] });
    await s.place(boss.id, id, s.other.id);
  });
});
