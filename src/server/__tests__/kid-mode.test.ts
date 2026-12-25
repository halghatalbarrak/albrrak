import { Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { requireAuth, type Actor } from "../auth";
import { createKidLink, endKidDevice, enterKidMode, exitKidMode, joinKid, kidOverview, kidSession, openKid, closeKid, requireKidOrAuth } from "../kid-mode";
import { assertCanSeeMarks } from "../mushaf-marks";
import { kidWard } from "../kid-ward";
import { createStudent, createUser } from "../testing/factories";
import { mintJwt } from "../testing/auth";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const NOW = new Date("2026-05-13T15:00:00Z");
const later = (min: number) => new Date(NOW.getTime() + min * 60_000);
const SESSION = { access_token: "a.b.c", refresh_token: "r-1" };
const asActor = (u: { id: string; roles: Role[] }): Actor => ({ id: u.id, roles: u.roles, realActorId: u.id, impersonating: false, previewMode: false });
const withKid = (token: string, headers: Record<string, string> = {}) => new Request("http://localhost/api/x", { headers: { cookie: `a=1; albrrak.kid=${token}`, ...headers } });

async function family(n = 1) {
  const guardian = await createUser(prisma, { roles: [Role.GUARDIAN] });
  const kids = [];
  for (let i = 0; i < n; i++) {
    const { student } = await createStudent(prisma);
    await prisma.guardianLink.create({ data: { guardianId: guardian.id, studentId: student.id } });
    kids.push(student);
  }
  return { guardian: asActor(guardian), kids };
}
const enter = (g: Actor, studentId: string, code: string | undefined = "1234") => enterKidMode(g, { studentId, code, session: SESSION, label: "iPhone" }, prisma);

describe("وضع الطالب", () => {
  it("المتصفّح للطالب وحده: يُردّ حساب وليّ الأمر ولو معه رمز دخوله، والخروج برمزه يعيد جلسته", async () => {
    const { guardian, kids: [kid] } = await family();
    const authId = "11111111-1111-4111-8111-111111111111";
    await prisma.user.update({ where: { id: guardian.id }, data: { authId } });
    const token = await enter(guardian, kid!.id);
    const bearer = { authorization: `Bearer ${await mintJwt(authId)}` };
    expect((await requireAuth(new Request("http://localhost/api/x", { headers: bearer }), prisma)).id).toBe(guardian.id);
    await expect(requireAuth(withKid(token, bearer), prisma)).rejects.toMatchObject({ key: "kidModeLocked" });

    const me = await requireKidOrAuth(withKid(token, bearer), prisma);
    expect(me).toMatchObject({ id: kid!.userId, roles: [Role.STUDENT] });
    await assertCanSeeMarks(me, kid!.id, prisma);
    const { student: other } = await createStudent(prisma);
    await expect(assertCanSeeMarks(me, other.id, prisma)).rejects.toMatchObject({ key: "marksNotYours" });

    await expect(exitKidMode(token, "9999", prisma, NOW)).rejects.toMatchObject({ key: "kidCodeWrong" });
    expect(await exitKidMode(token, "1234", prisma, NOW)).toEqual(SESSION);
    await expect(requireKidOrAuth(withKid(token), prisma)).rejects.toMatchObject({ key: "kidDeviceEnded" });
  });

  it("لا رمز ولا جلسة ولا رمز جهازٍ يُقرأ من القاعدة", async () => {
    const { guardian, kids: [kid] } = await family();
    const token = await enter(guardian, kid!.id);
    const stored = JSON.stringify([await prisma.kidCode.findMany(), await prisma.kidDevice.findMany()]);
    for (const secret of [token, SESSION.refresh_token, SESSION.access_token, '"1234"']) expect(stored).not.toContain(secret);
  });

  it("خمس محاولاتٍ خاطئة تقفل الرمز ربع ساعة ولو كان الصحيح بعدها", async () => {
    const { guardian, kids: [kid] } = await family();
    const token = await enter(guardian, kid!.id);
    const wrong = await Promise.allSettled(Array.from({ length: 8 }, () => exitKidMode(token, "0000", prisma, NOW)));
    expect(wrong.every((r) => r.status === "rejected")).toBe(true);
    await expect(exitKidMode(token, "1234", prisma, later(14))).rejects.toMatchObject({ key: "kidCodeLocked" });
    expect(await exitKidMode(token, "1234", prisma, later(16))).toEqual(SESSION);
  });

  it("لابنه وحده، ورمزٌ من أربعة أرقامٍ أوّل مرّة ثمّ يبقى", async () => {
    const { guardian, kids: [kid] } = await family();
    const { kids: [stranger] } = await family();
    await expect(enter(guardian, stranger!.id)).rejects.toMatchObject({ key: "notAuthorized" });
    await expect(enter({ ...guardian, impersonating: true }, kid!.id)).rejects.toMatchObject({ key: "kidOwnAccountOnly" });
    for (const bad of ["", "12", "12a4", "12345"]) await expect(enter(guardian, kid!.id, bad)).rejects.toMatchObject({ key: "kidCodeShape" });
    await enter(guardian, kid!.id);
    const again = await enter(guardian, kid!.id, "");
    expect(await exitKidMode(again, "1234", prisma, NOW)).toEqual(SESSION);
  });
});

describe("ربط جهاز الابن", () => {
  const link = (g: Actor, studentId: string, code = "1111") => createKidLink(g, { studentId, code }, prisma, NOW).then((x) => x.token);

  it("مرّةً واحدة، وخمس عشرة دقيقة", async () => {
    const { guardian, kids: [kid] } = await family();
    const one = await link(guardian, kid!.id);
    const both = await Promise.allSettled([joinKid(one, null, "iPad", prisma, later(1)), joinKid(one, null, "iPad", prisma, later(1))]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await expect(joinKid(await link(guardian, kid!.id), null, "iPad", prisma, later(16))).rejects.toMatchObject({ key: "kidLinkInvalid" });
    await expect(joinKid("x", null, "iPad", prisma, NOW)).rejects.toMatchObject({ key: "kidLinkInvalid" });
  });

  it("أكثر من ابنٍ على الجهاز: كلٌّ برمزه، ولا خروج منه إلى حساب", async () => {
    const { guardian, kids: [a, b] } = await family(2);
    const token = await joinKid(await link(guardian, a!.id, "1111"), null, "iPad", prisma, NOW);
    expect(await joinKid(await link(guardian, b!.id, "2222"), token, "iPad", prisma, NOW)).toBe(token);
    await closeKid(token, prisma);
    await expect(requireKidOrAuth(withKid(token), prisma)).rejects.toMatchObject({ key: "kidPickChild" });
    await expect(openKid(token, { studentId: a!.id, code: "2222" }, prisma, NOW)).rejects.toMatchObject({ key: "kidCodeWrong" });
    await openKid(token, { studentId: a!.id, code: "1111" }, prisma, NOW);
    expect((await requireKidOrAuth(withKid(token), prisma)).id).toBe(a!.userId);
    await expect(exitKidMode(token, "1111", prisma, NOW)).rejects.toMatchObject({ key: "notAuthorized" });
  });

  it("وليّ الأمر يرى الأجهزة وما راجعه ابنه بنفسه، ويفصلها فوراً، ولا يرى غيره", async () => {
    const { guardian, kids: [kid] } = await family();
    const { guardian: other } = await family();
    const token = await joinKid(await link(guardian, kid!.id), null, "iPad", prisma, NOW);
    await prisma.mushafReview.createMany({ data: [
      { studentId: kid!.id, surah: 112, ayah: 1, word: 2, reviewedBy: kid!.userId, reviewedAt: NOW },
      { studentId: kid!.id, surah: 113, ayah: 1, word: 0, reviewedBy: guardian.id, reviewedAt: NOW },
    ] });
    const seen = await kidOverview(guardian.id, prisma);
    expect(seen.children).toEqual([{ studentId: kid!.id, hasCode: true, reviews: [{ surah: 112, ayah: 1, word: 2, on: "2026-05-13" }] }]);
    expect(seen.devices).toMatchObject([{ kind: "LINKED", label: "iPad", children: [{ studentId: kid!.id }] }]);
    expect((await kidOverview(other.id, prisma)).devices).toEqual([]);
    await expect(endKidDevice(other, seen.devices[0]!.id, prisma)).rejects.toMatchObject({ key: "notAuthorized" });
    await endKidDevice(guardian, seen.devices[0]!.id, prisma);
    await expect(kidSession(token, prisma)).rejects.toMatchObject({ key: "kidDeviceEnded" });
    expect((await kidOverview(guardian.id, prisma)).devices).toEqual([]);
  });

  it("فُكّ ربط وليّ الأمر بابنه ⟵ ينتهي الجهاز", async () => {
    const { guardian, kids: [kid] } = await family();
    const token = await joinKid(await link(guardian, kid!.id), null, "iPad", prisma, NOW);
    await prisma.guardianLink.updateMany({ where: { studentId: kid!.id }, data: { status: "UNLINKED" } });
    await expect(kidSession(token, prisma)).rejects.toMatchObject({ key: "kidDeviceEnded" });
  });

  it("بلا حلقةٍ ولا مُدَّكِر: لا ورد، والشاشة تعمل", async () => {
    const { kids: [kid] } = await family();
    expect(await kidWard(kid!.userId, prisma)).toEqual({ wards: [], qaidah: false });
  });
});
