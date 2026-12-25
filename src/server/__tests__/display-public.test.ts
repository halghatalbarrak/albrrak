import { createHash } from "node:crypto";

import { PointGrantSource, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { mosqueToken } from "../display/screens";
import { getPreview, getPublicScreen } from "../display/public";
import { withinRateLimit } from "../display/rate-limit";
import { prisma, resetDb } from "../testing/helpers";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";

beforeAll(() => { process.env.DISPLAY_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64"); });
beforeEach(resetDb);
const link = async () => mosqueToken((await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] })).id, prisma);
afterAll(() => prisma.$disconnect());

// ش٢: القراءة العامّة — لا تكشف معرّفاتٍ داخليّة، الملغى يُرفَض، المعطّل يُستبعَد، ومن بلا نقاطٍ لا يظهر، وحدّ معدّل.

const NOW = new Date("2026-05-20T09:00:00.000Z");
const MAGHRIB_SHOW = new Date("2026-05-20T16:30:00.000Z"); // الأربعاء 19:30 بمكّة: وقت حلقات المغرب

async function seedProgramWithStudents() {
  const prog = await createProgram(prisma, ProgramKey.MARAQI);
  const circle = await createCircle(prisma, prog.id);
  const item = await prisma.pointItem.create({ data: { nameAr: "منحة", value: 1, grantSource: PointGrantSource.ADMIN } });
  const students: { id: string; userId: string; pts: number }[] = [];
  // ١٢ طالباً بنقاطٍ متفاوتة، منهم واحدٌ بصفر.
  for (let i = 0; i < 12; i++) {
    const { student } = await createStudent(prisma);
    await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: prog.id } });
    const pts = i === 11 ? 0 : (i + 1) * 10;
    if (pts) await prisma.pointTransaction.create({ data: { studentId: student.id, pointItemId: item.id, amount: pts, grantSource: PointGrantSource.ADMIN } });
    students.push({ id: student.id, userId: student.userId, pts });
  }
  // طالبٌ معطَّل (user.isActive=false) بنقاطٍ عالية — يجب ألّا يظهر.
  const disabled = await createStudent(prisma);
  await prisma.enrollment.create({ data: { studentId: disabled.student.id, circleId: circle.id, programId: prog.id } });
  await prisma.pointTransaction.create({ data: { studentId: disabled.student.id, pointItemId: item.id, amount: 9999, grantSource: PointGrantSource.ADMIN } });
  await prisma.user.update({ where: { id: disabled.student.userId }, data: { isActive: false } });
  return { prog, circle, students, disabledId: disabled.student.id };
}

interface Shown { slides: { ranking?: { points: number }[]; circles?: { average: number }[] }[]; segments: { show: string | null; plan: object | null }[] }
/** ما يصل التلفاز في وقت. */
async function show(at: Date): Promise<Shown> {
  const r = await getPublicScreen(await link(), "1.2.3.4", prisma, at);
  if (!r.ok) throw new Error(String(r.status));
  return r.data as Shown;
}

const noInternalIds = (data: unknown, ids: string[]) => {
  const json = JSON.stringify(data);
  for (const id of ids) expect(json.includes(id), `تسرّب معرّف ${id}`).toBe(false);
};

describe("شاشة المسجد — ترتيب البرنامج بلا معرّفات", () => {
  it("يُرتّب تنازليّاً، ويستبعد المعطَّل ومن نقاطه صفر، ولا يكشف معرّفاً داخليّاً", async () => {
    const { prog, circle, students, disabledId } = await seedProgramWithStudents();
    const data = await show(MAGHRIB_SHOW);
    expect(data.slides).toHaveLength(1);
    expect(data.slides[0]!.ranking!.map((x) => x.points)).toEqual([110, 100, 90, 80, 70, 60, 50, 40, 30, 20, 10]);
    noInternalIds(data, [prog.id, circle.id, disabledId, ...students.map((s) => s.id)]);
  });

  it("من نقاطه بالسالب لا يظهر، وأكثر من 30 يصلون كلّهم", async () => {
    const { prog, circle } = await seedProgramWithStudents();
    const item = await prisma.pointItem.findFirstOrThrow();
    for (let i = 0; i < 25; i++) {
      const { student } = await createStudent(prisma);
      await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: prog.id } });
      await prisma.pointTransaction.create({ data: { studentId: student.id, pointItemId: item.id, amount: i ? 200 + i : -5, grantSource: PointGrantSource.ADMIN } });
    }
    const points = (await show(MAGHRIB_SHOW)).slides[0]!.ranking!.map((x) => x.points);
    expect(points).toHaveLength(35); // 11 + 24
    expect(Math.min(...points)).toBeGreaterThan(0);
  });

  it("لا نقاط لأحد ⟵ الافتراضيّة في وقت العرض وفي استعراضه", async () => {
    await seedProgramWithStudents();
    await prisma.pointTransaction.deleteMany();
    const data = await show(MAGHRIB_SHOW);
    expect(data.segments[0]).toMatchObject({ show: null });
    expect(data.segments[0]!.plan).not.toBeNull();
    for (const what of ["ASR", "MAGHRIB", "MUDDAKIR"] as const)
      expect(await getPreview({ show: what }, prisma, MAGHRIB_SHOW)).toMatchObject({ segments: [{ show: null }], shows: {} });
  });

  it("حلقةٌ متوسّطها صفر لا تدخل المنافسة، ولا يصل صفرٌ إلى الشاشة", async () => {
    const { prog } = await seedProgramWithStudents();
    const item = await prisma.pointItem.findFirstOrThrow();
    for (const amount of [30, null]) {
      const c = await createCircle(prisma, prog.id);
      const { student } = await createStudent(prisma);
      await prisma.enrollment.create({ data: { studentId: student.id, circleId: c.id, programId: prog.id } });
      if (amount) await prisma.pointTransaction.create({ data: { studentId: student.id, pointItemId: item.id, amount, grantSource: PointGrantSource.ADMIN } });
    }
    const { slides } = await show(MAGHRIB_SHOW);
    expect(slides.at(-1)!.circles!.map((c) => c.average)).toEqual([55, 30]); // متوسّط 12 طالباً فيهم الصفر
    expect(slides.flatMap((x) => [...(x.ranking ?? []).map((r) => r.points), ...(x.circles ?? []).map((c) => c.average)])).not.toContain(0);
  });
});

describe("الرمز الملغى وحدّ المعدّل", () => {
  it("الرمز الملغى يُرفَض (404)", async () => {
    const token = await link();
    await prisma.displayScreenToken.updateMany({ data: { revokedAt: NOW } });
    expect(await getPublicScreen(token, "1.2.3.4", prisma, NOW)).toEqual({ ok: false, status: 404 });
  });

  it("withinRateLimit: 40 مسموحة والحادية والأربعون تتجاوز", async () => {
    let lastOk = true;
    for (let i = 0; i < 41; i++) lastOk = await withinRateLimit("tok", "9.9.9.9", prisma, NOW);
    expect(lastOk).toBe(false);
  });

  it("getPublicScreen يُرجع 429 عند تجاوز الحدّ", async () => {
    const token = await link();
    const rkey = `${createHash("sha256").update(token).digest("hex")}:5.5.5.5`;
    const windowStart = new Date(Math.floor(NOW.getTime() / 60000) * 60000);
    await prisma.displayRateHit.create({ data: { rkey, windowStart, count: 40 } }); // عند الحدّ
    expect(await getPublicScreen(token, "5.5.5.5", prisma, NOW)).toEqual({ ok: false, status: 429 });
  });
});
