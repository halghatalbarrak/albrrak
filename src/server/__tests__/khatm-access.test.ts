import { ProgramKey, Role, StudentState } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as donorKhatm } from "@/app/api/donor/khatm/route";
import { GET as khatm } from "@/app/api/khatm/route";
import { mintJwt } from "../testing/auth";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

// بطاقة الختمة لكلّ دور: من يراها، ومن يُمنع.
beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

let seq = 0;
async function actor(roles: Role[]) {
  const authId = `authsub-khatm-${++seq}`;
  return { user: await createUser(prisma, { roles, authId, isActive: true }), jwt: await mintJwt(authId) };
}
const call = (route: (req: Request) => Promise<Response>, jwt: string, query = "") => route(new Request(`http://x/api${query}`, { headers: { authorization: `Bearer ${jwt}` } }));
const ask = async (jwt: string, ...ids: string[]) => (await call(khatm, jwt, `?ids=${ids.join(",")}`)).status;

async function scaffold() {
  const program = await createProgram(prisma, ProgramKey.MARAQI);
  const make = async () => {
    const circle = await createCircle(prisma, program.id);
    const teacher = await actor([Role.TEACHER]);
    await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: teacher.user.id } });
    const { student, user } = await createStudent(prisma);
    await prisma.student.update({ where: { id: student.id }, data: { state: StudentState.IN_MARAQI } });
    await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: program.id } });
    return { circle, teacher, student, user };
  };
  return { mine: await make(), other: await make() };
}

describe("GET /api/khatm", () => {
  it("المعلّم طلابه، والإدارة الكلّ، ومن في الطلب واحدٌ ليس له ⟵ 403", async () => {
    const { mine, other } = await scaffold();
    expect(await ask(mine.teacher.jwt, mine.student.id)).toBe(200);
    expect(await ask(mine.teacher.jwt, mine.student.id, other.student.id)).toBe(403);
    for (const role of [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER, Role.REGISTRAR]) expect(await ask((await actor([role])).jwt, mine.student.id, other.student.id)).toBe(200);
    for (const role of [Role.DONOR, Role.RECITER, Role.STUDENT, Role.GUARDIAN, Role.ARIF]) expect(await ask((await actor([role])).jwt, mine.student.id)).toBe(403);
    expect(await ask(mine.teacher.jwt)).toBe(400);
  });

  it("وليّ الأمر ابنه وحده، والطالب نفسه باسم «me»", async () => {
    const { mine, other } = await scaffold();
    const guardian = await actor([Role.GUARDIAN]);
    await prisma.guardianLink.create({ data: { guardianId: guardian.user.id, studentId: mine.student.id } });
    expect(await ask(guardian.jwt, mine.student.id)).toBe(200);
    expect(await ask(guardian.jwt, other.student.id)).toBe(403);
    const student = await actor([Role.STUDENT]);
    await prisma.student.update({ where: { id: mine.student.id }, data: { userId: student.user.id } });
    const res = await call(khatm, student.jwt, "?ids=me");
    expect(await res.json()).toEqual({ me: { kind: "NO_TRACK", donePct: 0 } });
    expect(await ask(student.jwt, other.student.id)).toBe(403);
  });

  it("مشرف المُدَّكِر حفّاظه وحدهم، وبعد انتهاء إشرافه 403", async () => {
    const { mine, other } = await scaffold();
    const sup = await actor([Role.ARIF]);
    const link = await prisma.muddakirSupervision.create({ data: { supervisorId: sup.user.id, studentId: mine.student.id } });
    expect(await ask(sup.jwt, mine.student.id)).toBe(200);
    expect(await ask(sup.jwt, other.student.id)).toBe(403);
    await prisma.muddakirSupervision.update({ where: { id: link.id }, data: { endedAt: new Date() } });
    expect(await ask(sup.jwt, mine.student.id)).toBe(403);
  });
});

describe("GET /api/donor/khatm", () => {
  it("طلاب الحلقات التي يكفلها وحدها، بلا اسمٍ ولا معرّفٍ ولا تاريخ", async () => {
    const { mine, other } = await scaffold();
    const donor = await actor([Role.DONOR]);
    const read = async () => (await (await call(donorKhatm, donor.jwt)).json()) as { circles: { circleName: string; students: object[] }[] };
    expect(await read()).toEqual({ circles: [] });
    const link = await prisma.donorCircle.create({ data: { donorId: donor.user.id, circleId: mine.circle.id, startDate: new Date("2026-01-01") } });
    const got = await read();
    expect(got.circles).toEqual([{ circleName: mine.circle.nameAr, students: [{ kind: "NO_TRACK", donePct: 0 }] }]);
    for (const secret of [mine.student.id, mine.user.nameAsInId, other.student.id]) expect(JSON.stringify(got)).not.toContain(secret);
    await prisma.donorCircle.update({ where: { id: link.id }, data: { endDate: new Date("2026-02-01") } });
    expect(await read()).toEqual({ circles: [] });
    expect((await call(donorKhatm, mine.teacher.jwt)).status).toBe(403);
  });
});
