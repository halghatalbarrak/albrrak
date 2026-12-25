import { PointGrantSource, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import type { Actor } from "../auth";
import { homePreview, homeScreens, linkTv, pairTv, tvData, unlinkTv } from "../display/home";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

// شاشة البيت (بند ١٠): لوليّ الأمر وحده، وربط التلفاز برمز QR وفكّه.

const NOW = new Date("2026-12-28T15:00:00Z");
const later = (min: number) => new Date(NOW.getTime() + min * 60_000);
const asActor = (u: { id: string; roles: Role[] }): Actor => ({ id: u.id, roles: u.roles, realActorId: u.id, impersonating: false, previewMode: false });
const user = async (...roles: Role[]) => asActor(await createUser(prisma, { roles }));

/** حلقةٌ من 12 طالباً، والابن سابعهم بنقاطٍ 60. */
async function family() {
  const guardian = await user(Role.GUARDIAN);
  const prog = await createProgram(prisma, ProgramKey.MARAQI), circle = await createCircle(prisma, prog.id);
  const item = await prisma.pointItem.create({ data: { nameAr: "منحة", value: 1, grantSource: PointGrantSource.ADMIN } });
  const ids: string[] = [];
  for (let i = 1; i <= 12; i++) {
    const { student } = await createStudent(prisma);
    await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: prog.id } });
    await prisma.pointTransaction.create({ data: { studentId: student.id, pointItemId: item.id, amount: i * 10, grantSource: PointGrantSource.ADMIN } });
    ids.push(student.id);
  }
  const link = await prisma.guardianLink.create({ data: { guardianId: guardian.id, studentId: ids[5]! } });
  return { guardian, son: ids[5]!, other: ids[0]!, ids, link, secrets: [...ids, prog.id, circle.id, guardian.id] };
}

describe("لوليّ الأمر وحده", () => {
  it("يعاين ابنه: نقاطه وترتيبه والعشرة الأوائل، بلا معرّفات", async () => {
    const f = await family();
    const data = await homePreview(f.guardian, f.son, prisma, NOW);
    expect(data.slides).toHaveLength(1);
    expect(data.slides[0]!.son).toMatchObject({ points: 60, rank: 7 });
    expect(data.slides[0]!.top).toHaveLength(10);
    expect(data.slides[0]!.top.filter((x) => x.isSon).map((x) => x.rank)).toEqual([7]);
    for (const id of f.secrets) expect(JSON.stringify(data)).not.toContain(id);
  });
  it("ابنٌ بلا نقاط: بلا ترتيبٍ ولا صفّ، ومن نقاطه صفرٌ لا يظهر في الأوائل", async () => {
    const f = await family();
    await prisma.pointTransaction.deleteMany({ where: { studentId: { in: f.ids.slice(3) } } });
    const slide = (await homePreview(f.guardian, f.son, prisma, NOW)).slides[0]!;
    expect(slide.son.rank).toBeNull();
    expect(slide.top.map((x) => x.points)).toEqual([30, 20, 10]);
  });
  it("المدير والمعلّم ووليّ أمرٍ آخر، ومن فُكّ ربطه بالابن: يُمنعون من الخادم", async () => {
    const f = await family();
    const { pair } = await pairTv(null, "TV", prisma, NOW);
    for (const a of [await user(Role.SUPER_ADMIN, Role.CIRCLE_MANAGER), await user(Role.TEACHER), await user(Role.GUARDIAN)]) {
      await expect(homePreview(a, f.son, prisma, NOW)).rejects.toThrow();
      await expect(linkTv(a, { studentId: f.son, pair }, prisma, NOW)).rejects.toThrow();
      expect(await homeScreens(a, prisma)).toEqual({ children: [], tvs: [] });
    }
    await expect(homePreview(f.guardian, f.other, prisma, NOW)).rejects.toThrow();
    await expect(homePreview({ ...f.guardian, impersonating: true }, f.son, prisma, NOW)).rejects.toThrow();
    await prisma.guardianLink.update({ where: { id: f.link.id }, data: { status: "UNLINKED" } });
    await expect(homePreview(f.guardian, f.son, prisma, NOW)).rejects.toThrow();
  });
});

describe("ربط التلفاز", () => {
  it("لا يعرض شيئاً حتى يُربط، ثمّ شاشة الابن، ثمّ يعود بعد فكّ الربط", async () => {
    const f = await family();
    const tv = await pairTv(null, "LG TV", prisma, NOW);
    expect(await tvData(tv.token, prisma, NOW)).toBe("WAIT");
    await linkTv(f.guardian, { studentId: f.son, pair: tv.pair }, prisma, later(1));
    expect(await tvData(tv.token, prisma, later(1))).toMatchObject({ kind: "HOME", slides: [{ son: { points: 60 } }] });
    const { tvs } = await homeScreens(f.guardian, prisma);
    expect(tvs).toMatchObject([{ label: "LG TV", lastSeenAt: later(1).toISOString() }]);
    await expect(unlinkTv(await user(Role.GUARDIAN), tvs[0]!.id, prisma)).rejects.toThrow();
    await unlinkTv(f.guardian, tvs[0]!.id, prisma, later(2));
    expect(await tvData(tv.token, prisma, later(2))).toBe("ENDED");
    expect((await homeScreens(f.guardian, prisma)).tvs).toEqual([]);
    expect(await prisma.homeTv.count()).toBe(1); // فكٌّ بلا حذف
  });
  it("رمز QR لمرّةٍ واحدة وعشر دقائق، والجديد يُبطل القديم", async () => {
    const f = await family();
    const a = await pairTv(null, "TV", prisma, NOW);
    await expect(linkTv(f.guardian, { studentId: f.son, pair: a.pair }, prisma, later(11))).rejects.toThrow();
    const b = await pairTv(a.token, "TV", prisma, later(11));
    expect(b.token).toBe(a.token);
    await expect(linkTv(f.guardian, { studentId: f.son, pair: a.pair }, prisma, later(12))).rejects.toThrow();
    await linkTv(f.guardian, { studentId: f.son, pair: b.pair }, prisma, later(12));
    await expect(linkTv(f.guardian, { studentId: f.son, pair: b.pair }, prisma, later(12))).rejects.toThrow();
    expect(await prisma.homeTv.count()).toBe(1);
  });
  it("من صوّر رمز QR لا يفتح به الشاشة، وتلفازٌ مربوطٌ لا يُعاد ربطه من جهته", async () => {
    const f = await family();
    const tv = await pairTv(null, "TV", prisma, NOW);
    await linkTv(f.guardian, { studentId: f.son, pair: tv.pair }, prisma, NOW);
    expect(await tvData(tv.pair, prisma, NOW)).toBe("ENDED");
    expect((await pairTv(tv.token, "TV", prisma, NOW)).token).not.toBe(tv.token);
    expect(await tvData(tv.token, prisma, NOW)).toMatchObject({ kind: "HOME" });
  });
  it("إن فُكّ ربط وليّ الأمر بالابن انطفأت الشاشة", async () => {
    const f = await family();
    const tv = await pairTv(null, "TV", prisma, NOW);
    await linkTv(f.guardian, { studentId: f.son, pair: tv.pair }, prisma, NOW);
    await prisma.guardianLink.update({ where: { id: f.link.id }, data: { status: "UNLINKED" } });
    expect(await tvData(tv.token, prisma, NOW)).toBe("ENDED");
  });
});
