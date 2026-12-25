import { ProgressState, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { drawStudent, getDraw, getLotFaces, listDrawCircles, recordDrawHasad, returnLot, startCycle } from "../hasad-draw";
import { startEmergency } from "../hasad-open";
import { AuthorizationError, ValidationError } from "../errors";
import { hasadWorld } from "../testing/hasad";
import { prisma, resetDb } from "../testing/helpers";
import { createUser } from "../testing/factories";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

describe("القرعة", () => {
  const actor = (u: { id: string }, role: Role) => ({ id: u.id, roles: [role] });
  async function drawScaffold() {
    const s = await hasadWorld(4);
    for (const id of s.ids.slice(0, 3)) await s.hifz(3, 90, 114, 6, true, id); // الرابع بلا محفوظ
    return { ...s, r: actor(s.reciter, Role.RECITER), m: actor(s.manager, Role.CIRCLE_MANAGER), t: actor(s.teacher, Role.TEACHER) };
  }

  it("لا يتكرّر أحدٌ حتى يُسحب الجميع، ثمّ دورةٌ جديدة؛ ومن لا محفوظ له لا يدخل", async () => {
    const s = await drawScaffold();
    const round = async () => [(await drawStudent(s.r, s.circle.id, prisma)).studentId, (await drawStudent(s.r, s.circle.id, prisma)).studentId, (await drawStudent(s.r, s.circle.id, prisma)).studentId].sort();
    const all = s.ids.slice(0, 3).sort();
    expect(await round()).toEqual(all);
    expect((await getDraw(s.r, s.circle.id, prisma)).cycle).toBe(2);
    expect(await round()).toEqual(all);
    expect(await prisma.drawLot.count({ where: { cycle: 2 } })).toBe(3);
  });

  it("سحبان متزامنان لا يختاران الطالب نفسه", async () => {
    const s = await drawScaffold();
    const lots = await Promise.all([drawStudent(s.r, s.circle.id, prisma), drawStudent(s.m, s.circle.id, prisma)]);
    expect(lots[0].studentId).not.toBe(lots[1].studentId);
  });

  it("«غائب — أعِده» يُرجعه، و«دورة جديدة» للمدير وحده", async () => {
    const s = await drawScaffold();
    const lot = await drawStudent(s.t, s.circle.id, prisma);
    await returnLot(s.t, lot.lotId, prisma);
    expect(await getDraw(s.t, s.circle.id, prisma)).toMatchObject({ cycle: 1, current: null });
    expect((await getDraw(s.t, s.circle.id, prisma)).students.some((x) => x.drawn)).toBe(false);
    await expect(returnLot(s.t, lot.lotId, prisma)).rejects.toBeInstanceOf(ValidationError);
    await drawStudent(s.t, s.circle.id, prisma);
    await expect(startCycle(s.t, s.circle.id, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    expect(await startCycle(s.m, s.circle.id, prisma)).toBe(2);
    expect((await getDraw(s.m, s.circle.id, prisma)).students.some((x) => x.drawn)).toBe(false);
  });

  it("معلّمٌ من خارج الحلقة لا يرى قرعتها، ومعلّمها لا يحصد طالبه", async () => {
    const s = await drawScaffold();
    const other = actor(await createUser(prisma, { roles: [Role.TEACHER] }), Role.TEACHER);
    expect(await listDrawCircles(other, prisma)).toEqual([]);
    await expect(drawStudent(other, s.circle.id, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    const lot = await drawStudent(s.t, s.circle.id, prisma);
    expect((await getDraw(s.t, s.circle.id, prisma)).current?.canStart).toBe(false);
    await expect(getLotFaces({ id: s.teacher.id, roles: [Role.TEACHER, Role.RECITER] }, lot.lotId, prisma)).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("الأوجه من محفوظه وثابتة، والحصاد مرّةً واحدة ولا ينقل حزباً", async () => {
    const s = await drawScaffold();
    const lot = await drawStudent(s.r, s.circle.id, prisma);
    const pages = await getLotFaces(s.r, lot.lotId, prisma);
    expect(pages).toHaveLength(5);
    expect(pages.every((p) => p === 1 || p >= 594)).toBe(true); // حتى البلد
    expect(await getLotFaces(s.r, lot.lotId, prisma)).toEqual(pages);
    const args = { lotId: lot.lotId, errors: [], hesitations: [] };
    await expect(recordDrawHasad(s.r, { ...args, hesitations: [{ faceNo: 300 }] }, prisma)).rejects.toBeInstanceOf(ValidationError);
    expect((await recordDrawHasad(s.r, args, prisma)).rank).toBe("EXCELLENT");
    expect((await getDraw(s.r, s.circle.id, prisma)).current?.result).toEqual({ rank: "EXCELLENT" });
    await expect(recordDrawHasad(s.r, args, prisma)).rejects.toBeInstanceOf(ValidationError);
    // للتدريب: لا يوقف ولا يعاقب ولو رسب.
    expect(await prisma.hasadCase.count()).toBe(0);
    expect(await prisma.stageProgress.count({ where: { studentId: lot.studentId, state: ProgressState.COMPLETED } })).toBe(0);
  });

  it("الموقوف للحصاد لا تدور عليه القرعة", async () => {
    const s = await drawScaffold();
    await startEmergency(s.m, s.ids[0]!, prisma);
    expect((await getDraw(s.r, s.circle.id, prisma)).students.map((x) => x.id).sort()).toEqual(s.ids.slice(1, 3).sort());
  });
});
