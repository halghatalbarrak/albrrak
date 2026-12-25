import { createHash } from "node:crypto";

import { Role } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { splitDisplayName } from "@/lib/display-name";
import { isMosqueToken, mosqueToken } from "../display/screens";
import { createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeAll(() => { process.env.DISPLAY_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64"); });
beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

// مُقسِّم الاسم، ورابط شاشة المسجد الثابت.

describe("splitDisplayName — الأوّل + الأب + العائلة", () => {
  it("ثلاث كلمات ⟵ الثلاثة؛ وأربع ⟵ الأوّل والأب والعائلة (يُسقط الجدّ)", () => {
    expect(splitDisplayName("عبدالله محمد القحطاني").display).toBe("عبدالله محمد القحطاني");
    expect(splitDisplayName("عبدالله محمد سعد القحطاني").display).toBe("عبدالله محمد القحطاني");
  });
  it("كلمتان ⟵ الاسمان؛ وواحدة ⟵ الأوّل", () => {
    expect(splitDisplayName("محمد القحطاني").display).toBe("محمد القحطاني");
    expect(splitDisplayName("محمد").display).toBe("محمد");
  });
  it("يُسقط «بن»؛ ويدمج «آل» بما بعدها", () => {
    expect(splitDisplayName("خالد بن عبدالله").display).toBe("خالد عبدالله");
    expect(splitDisplayName("فهد عبدالعزيز آل سعود").display).toBe("فهد عبدالعزيز آل سعود");
  });
});

const admin = async () => (await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] })).id;

describe("رابط شاشة المسجد: واحدٌ ثابت", () => {
  it("كلّ نسخٍ يعيد الرابط نفسه ولو ضُغط مرّتين معاً أو من مديرَين", async () => {
    const [a, b] = [await admin(), await admin()];
    const [x, y] = await Promise.all([mosqueToken(a, prisma), mosqueToken(b, prisma)]);
    expect(y).toBe(x);
    expect(await mosqueToken(a, prisma)).toBe(x);
    expect([await prisma.displayScreen.count(), await prisma.displayScreenToken.count()]).toEqual([1, 1]);
    expect(await isMosqueToken(x, prisma)).toBe(true);
    const row = await prisma.displayScreenToken.findFirstOrThrow();
    expect(row.tokenHash).toBe(createHash("sha256").update(x).digest("hex"));
    expect(row.tokenEnc).not.toContain(x);
  });
  it("غير مدير المنصّة يُرفض، ولا يُنشأ شيء", async () => {
    for (const role of [Role.TEACHER, Role.GUARDIAN]) await expect(mosqueToken((await createUser(prisma, { roles: [role] })).id, prisma)).rejects.toThrow();
    expect(await prisma.displayScreen.count()).toBe(0);
  });
  it("بلا مفتاح التشفير لا يُنشأ رابطٌ لا يمكن نسخه ثانيةً", async () => {
    const key = process.env.DISPLAY_TOKEN_KEY;
    delete process.env.DISPLAY_TOKEN_KEY;
    try { await expect(mosqueToken(await admin(), prisma)).rejects.toThrow(); } finally { process.env.DISPLAY_TOKEN_KEY = key; }
    expect(await prisma.displayScreenToken.count()).toBe(0);
  });
  it("الشاشة المحذوفة تبقى محذوفة ورابطها لا يعمل، والجديدة برابطها", async () => {
    const old = await prisma.displayScreen.create({ data: { kind: "MOSQUE", nameAr: "قديمة", deletedAt: new Date() } });
    await prisma.displayScreenToken.create({ data: { screenId: old.id, tokenHash: createHash("sha256").update("old-token").digest("hex") } });
    const token = await mosqueToken(await admin(), prisma);
    expect(await isMosqueToken("old-token", prisma)).toBe(false);
    expect(await isMosqueToken(token, prisma)).toBe(true);
    expect((await prisma.displayScreen.findUniqueOrThrow({ where: { id: old.id } })).deletedAt).not.toBeNull();
  });
  it("الملغى والخاطئ والفارغ ورابط بيتٍ قديم: لا تعمل", async () => {
    const token = await mosqueToken(await admin(), prisma);
    const home = await prisma.displayScreen.create({ data: { kind: "HOME", nameAr: "بيت", studentId: "s" } });
    await prisma.displayScreenToken.create({ data: { screenId: home.id, tokenHash: createHash("sha256").update("home-token").digest("hex") } });
    for (const x of ["home-token", "لا-وجود-له", ""]) expect(await isMosqueToken(x, prisma)).toBe(false);
    await prisma.displayScreenToken.updateMany({ data: { revokedAt: new Date() } });
    expect(await isMosqueToken(token, prisma)).toBe(false);
  });
});
