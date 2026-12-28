import { ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET } from "@/app/api/donor/impact/route";
import { GET as familyGET } from "@/app/api/guardian/family/route";
import { AYAH_LETTERS } from "../ayah-letters";
import { donorImpact, periodStarts } from "../donor-impact";
import { familyOf } from "../family";
import { mintJwt } from "../testing/auth";
import { createCircle, createProgram, createStudent, createUser, seedMushafFaces } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(async () => { await resetDb(); await seedMushafFaces(prisma); });
afterAll(() => prisma.$disconnect());

// الاثنين 28 ديسمبر 2026 = 19 رجب 1448.
const NOW = new Date("2026-12-28T15:00:00Z"), day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const letters = (from: number, to: number) => { let n = 0; for (let i = from; i <= to; i++) n += AYAH_LETTERS[i]!; return n; };

async function student(circleId: string, programId: string) {
  const { student: s, user } = await createStudent(prisma);
  await prisma.enrollment.create({ data: { studentId: s.id, circleId, programId, startedAt: day("2026-12-01") } });
  return { id: s.id, name: user.nameAsInId };
}
async function circle(count: number) {
  const program = await createProgram(prisma, ProgramKey.MARAQI), c = await createCircle(prisma, program.id), list = [];
  for (let i = 0; i < count; i++) list.push(await student(c.id, program.id));
  return { circleId: c.id, list };
}
/** حفظُ مقطعٍ متقن من سورة البقرة. */
const hifz = (circleId: string, studentId: string, on: string, from: number, to: number) => prisma.dailySession.create({ data: { studentId, circleId, date: day(on), hifzMastered: true, hifzFromSurah: 2, hifzFromAyah: from, hifzToSurah: 2, hifzToAyah: to } });

describe("أثر عطائك", () => {
  it("حروف المصحف بعدد آياته", () => {
    expect(letters(1, 6236)).toBe(325_386);
    expect(letters(1, 7)).toBe(139);
  });

  it("بدايات المدد بالشهور الهجريّة", () => {
    const s = periodStarts("2026-12-28", "2026-09-01");
    expect(s.week).toBe("2026-12-22");
    expect(s.all).toBe("2026-09-01");
    expect(s.quarter < s.month && s.year < s.quarter).toBe(true);
  });

  it("المقطع لا يُعدّ مرّتين: لا في اليوم نفسه، ولا إن أُعيد حفظه", async () => {
    const { circleId, list } = await circle(3);
    for (const x of list) { await hifz(circleId, x.id, "2026-12-27", 1, 5); await hifz(circleId, x.id, "2026-12-28", 3, 8); }
    const { month } = (await donorImpact(prisma, NOW)).periods;
    expect(month.ayahs).toBe(24); // 8 آياتٍ لكلّ طالب
    expect(month.letters).toBe(3 * letters(8, 15));
    expect(month.parts).toMatchObject({ tarseekh: null, review: null, sard: null });
    expect(month.pages).toBe(month.parts.hifz);
    expect(month.people).toBe(3);
  });

  it("ما يُحسب من أقلّ من ثلاثة لا يظهر", async () => {
    const { circleId, list } = await circle(2);
    for (const x of list) { await hifz(circleId, x.id, "2026-12-28", 1, 50); await prisma.attendance.create({ data: { studentId: x.id, circleId, date: day("2026-12-28"), status: "PRESENT", recordedBy: "t" } }); }
    const { periods, harvest } = await donorImpact(prisma, NOW);
    for (const p of Object.values(periods)) expect(p).toMatchObject({ pages: null, ayahs: null, letters: null, people: null, attendance: null, khatm: null });
    expect(harvest).toBeNull();
  });

  it("للمانح والمشرف العام وحدهما، بلا اسمٍ ولا معرّف", async () => {
    const { circleId, list } = await circle(3);
    for (const x of list) await hifz(circleId, x.id, "2026-12-28", 1, 5);
    const ask = async (role: Role) => { const authId = `impact-${role}`; await createUser(prisma, { roles: [role], authId }); return GET(new Request("http://t/api/donor/impact", { headers: { authorization: `Bearer ${await mintJwt(authId)}` } })); };
    const res = await ask(Role.DONOR), body = await res.text();
    expect(res.status).toBe(200);
    for (const x of list) { expect(body).not.toContain(x.id); expect(body).not.toContain(x.name); }
    for (const role of [Role.TEACHER, Role.GUARDIAN, Role.STUDENT]) expect((await ask(role)).status).toBe(403);
  });
});

describe("لوحة الأبناء", () => {
  it("أبناؤه وحدهم: النقاط، والترتيب الحقيقيّ، وأوجه الشهر، والحضور", async () => {
    const { circleId, list } = await circle(4), guardian = await createUser(prisma, { roles: [Role.GUARDIAN], authId: "family" });
    const item = await prisma.pointItem.create({ data: { nameAr: "منحة", value: 1, grantSource: "ADMIN" } });
    for (const [i, n] of [40, 30, 20].entries()) await prisma.pointTransaction.create({ data: { studentId: list[i]!.id, pointItemId: item.id, amount: n, grantSource: "ADMIN" } });
    for (const i of [2, 3]) await prisma.guardianLink.create({ data: { guardianId: guardian.id, studentId: list[i]!.id } });
    await prisma.guardianLink.create({ data: { guardianId: guardian.id, studentId: list[0]!.id, status: "UNLINKED" } });
    await hifz(circleId, list[2]!.id, "2026-12-28", 1, 25); // الأوجه 2 و3 و4
    for (const [d, status] of [["2026-12-27", "PRESENT"], ["2026-12-28", "ABSENT_UNEXCUSED"], ["2026-12-24", "PRE_EXCUSED"]] as const) await prisma.attendance.create({ data: { studentId: list[2]!.id, circleId, date: day(d), status, recordedBy: "t" } });
    const family = await familyOf(guardian.id, prisma, NOW), of = (i: number) => family.find((x) => x.studentId === list[i]!.id);
    expect(family).toHaveLength(2);
    expect(of(2)).toMatchObject({ points: 20, places: [{ rank: 3 }], attendance: 50 });
    expect(of(2)!.faces).toBeGreaterThan(1);
    expect(of(3)).toMatchObject({ points: 0, places: [{ rank: null }], faces: 0, attendance: null });
    const res = await familyGET(new Request("http://t/api/guardian/family", { headers: { authorization: `Bearer ${await mintJwt("family")}` } }));
    expect(((await res.json()) as { children: unknown[] }).children).toHaveLength(2);
    expect((await familyGET(new Request("http://t/api/guardian/family"))).status).toBe(401);
  });
});
