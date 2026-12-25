import { randomUUID } from "node:crypto";
import { MuddakirStaffRole, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as myScreen } from "@/app/api/listener/route";
import { POST as turnRoute } from "@/app/api/listener/turn/route";
import { GET as liveGET, POST as livePOST } from "@/app/api/muddakir/quran-day/live/route";
import { GET as mineGET } from "@/app/api/muddakir/quran-day/mine/route";
import { POST as dayPOST } from "@/app/api/muddakir/quran-day/route";
import type { ListenerView } from "../muddakir-listeners";
import { setListenerStopped } from "../muddakir-listeners";
import { ensureMuddakirProfile } from "../muddakir-profile";
import { assertCanSeeMarks } from "../mushaf-marks";
import { closeQuranDay, closingPreview, quranDayReport, recordQuranDay } from "../quran-day";
import type { LiveView, MyTurn } from "../quran-day-live";
import { quranDayRecords } from "../quran-day-record";
import { mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser, seedHizbBoundaries, seedMushafFaces } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

let programId: string, seq = 0;
beforeEach(async () => {
  await resetDb();
  await Promise.all([seedMushafFaces(prisma), seedHizbBoundaries(prisma)]);
  programId = (await createProgram(prisma, ProgramKey.MUDDAKIR)).id;
});
afterAll(() => prisma.$disconnect());

type Person = { id: string; headers: HeadersInit };
const headersOf = async (authId: string) => ({ authorization: `Bearer ${await mintJwt(authId)}`, "content-type": "application/json" });
async function person(roles: Role[] = [], staff?: MuddakirStaffRole): Promise<Person> {
  const authId = `quran-live-${++seq}`;
  const user = await createUser(prisma, { roles, authId });
  if (staff) await prisma.muddakirStaff.create({ data: { userId: user.id, role: staff, assignedBy: user.id } });
  return { id: user.id, headers: await headersOf(authId) };
}
async function listener(): Promise<Person> {
  const p = await person();
  await prisma.muddakirListener.create({ data: { userId: p.id, inviteId: "i" } });
  return p;
}
/** حافظٌ محفوظه أجزاءٌ كاملة من أوّل المصحف. */
async function hafiz(juz = 2) {
  const authId = `quran-live-${++seq}`;
  const { user, student } = await createStudent(prisma);
  await prisma.user.update({ where: { id: user.id }, data: { authId } });
  await ensureMuddakirProfile(prisma, student.id);
  await prisma.enrollment.create({ data: { studentId: student.id, programId } });
  if (juz) await prisma.muddakirFace.createMany({ data: Array.from({ length: 1 + juz * 20 }, (_, i) => ({ studentId: student.id, page: i + 1, state: "IN_REVIEW" as const })) });
  return { id: student.id, headers: await headersOf(authId) };
}
const req = (p: Person, body?: object, q = "") => new Request(`http://t/${q}`, { headers: p.headers, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) });
const act = async (p: Person, body: object) => { const r = await livePOST(req(p, body)); return { status: r.status, body: (await r.json()) as LiveView & { key?: string } }; };
const look = async (p: Person) => (await (await liveGET(req(p))).json()) as LiveView;
const screen = async (p: Person) => (await (await myScreen(req(p))).json()) as ListenerView;
const mine = async (p: Person) => ((await (await mineGET(req(p, undefined, "?turn=1"))).json()) as { turn: MyTurn | null }).turn;
const attend = (p: Person, ids: string[], status = "PRESENT") => act(p, { action: "attend", studentIds: ids, status });
const board = (p: Person, l: Person, extra: object = { status: "READY" }) => act(p, { action: "board", listenerId: l.id, ...extra });

/** يسمّع مقطع من على لوحته كلّه، وينهيه. يعيد [الحافظ، أجزاؤه]. */
async function hear(l: Person, { finish = true, only = 99 } = {}): Promise<[string, number[]]> {
  const v = await screen(l), h = v.hafiz[0]!;
  const events = h.hizbs!.slice(0, only).map((z) => ({ clientEventId: randomUUID(), type: "DONE", occurredAt: new Date().toISOString(), payload: { dayId: v.dayId, studentId: h.id, hizb: z.hizb } }));
  expect(await recordQuranDay(l.id, events)).toEqual({ rejected: [] });
  if (finish) expect((await turnRoute(req(l, { action: "finish", turnId: v.live!.turnId }))).status).toBe(200);
  return [h.id, [...new Set(h.hizbs!.map((z) => z.juz))]];
}
/** يومٌ مفتوحٌ للتحضير بمسمّعين وحفّاظ. */
async function scene(listeners: number, juz: number[]) {
  const m = await person([], "MANAGER");
  const ls: Person[] = []; for (let i = 0; i < listeners; i++) ls.push(await listener());
  const hs = []; for (const j of juz) hs.push(await hafiz(j));
  expect((await dayPOST(req(m, { action: "open" }))).status).toBe(200);
  return { m, ls, hs, ids: hs.map((h) => h.id) };
}
const start = async (m: Person, ls: Person[], ids: string[]) => { for (const l of ls) await board(m, l); await attend(m, ids); expect((await act(m, { action: "launch" })).status).toBe(200); };

describe("التحضير والإطلاق", () => {
  it("لا يُوزَّع أحدٌ قبل الإطلاق، ولا يُطلق بلا حاضرين، ولا يُوزَّع إلّا الحاضر", async () => {
    const { m, ls, hs, ids } = await scene(3, [2, 2, 2]);
    expect((await look(m)).boards.map((b) => [b.number, b.status])).toEqual([[1, "OFF"], [2, "OFF"], [3, "OFF"]]);
    expect(await act(m, { action: "launch" })).toMatchObject({ status: 400, body: { key: "quranDayNotReady" } });
    await board(m, ls[0]!); await board(m, ls[1]!);
    await attend(m, [ids[0]!]); await attend(m, [ids[1]!], "ABSENT");
    expect(await prisma.quranDayTurn.count()).toBe(0);
    expect(await mine(hs[0]!)).toMatchObject({ launched: false, now: null });
    await act(m, { action: "launch" });
    expect((await prisma.quranDayTurn.findMany()).map((t) => t.studentId)).toEqual([ids[0]]);
    expect(await mine(hs[1]!)).toBeNull();
  });

  it("رقم اللوحة واحدٌ عند المسمّع والحافظ، ولكلٍّ من عنده وحده", async () => {
    const { m, ls, hs, ids } = await scene(2, [1, 3]);
    await board(m, ls[0]!, { number: 7 });
    await start(m, ls, ids);
    for (const h of hs) {
      const at = (await mine(h))!.now!;
      const by = await Promise.all(ls.map(screen)).then((all) => all.find((v) => v.live!.number === at.board)!);
      expect(by.hafiz.map((x) => x.id)).toEqual([h.id]);
      expect([...new Set(by.hafiz[0]!.hizbs!.map((z) => z.juz))]).toEqual(at.juzs);
      await expect(assertCanSeeMarks({ id: by.listenerId, roles: [] }, h.id)).resolves.toBeUndefined();
    }
    expect((await look(m)).boards.map((b) => b.number).sort()).toContain(7);
    // تبادل الرقمين.
    const [a, b] = (await look(m)).boards;
    await act(m, { action: "board", listenerId: a!.listenerId, number: b!.number! });
    expect((await look(m)).boards.map((x) => [x.listenerId, x.number])).toEqual([[b!.listenerId, a!.number], [a!.listenerId, b!.number]]);
  });
});

describe("التوزيع", () => {
  it("المقطع جزءان على الأكثر، ولا يعود إلى مسمّعٍ حتّى يمرّ على الجميع، ويأتي التالي عند الفراغ", async () => {
    const { m, ls, ids } = await scene(3, [7]);
    await start(m, ls, ids);
    const seen: string[] = [], juzs: number[][] = [];
    for (let i = 0; i < 4; i++) {
      const turn = await prisma.quranDayTurn.findFirstOrThrow({ where: { endedAt: null } });
      seen.push(turn.listenerUserId);
      juzs.push((await hear(ls.find((l) => l.id === turn.listenerUserId)!))[1]);
    }
    expect(juzs).toEqual([[1, 2], [3, 4], [5, 6], [7]]);
    expect(new Set(seen.slice(0, 3)).size).toBe(3);
    expect((await look(m)).hafiz[0]).toMatchObject({ board: null });
  });

  it("الأكثر من المسمّعين: المنتظر يدخل فور الفراغ، والمتأخّر يُدرَك قبل من مرّ", async () => {
    const { m, ls, ids } = await scene(1, [4, 2, 2]);
    await start(m, ls, ids.slice(0, 2));
    const first = (await hear(ls[0]!))[0];
    const second = (await screen(ls[0]!)).hafiz[0]!.id;
    expect(second).not.toBe(first);
    await attend(m, [ids[2]!]);
    expect((await look(m)).hafiz.find((h) => h.studentId === ids[2])).toMatchObject({ late: true, board: null });
    await hear(ls[0]!);
    expect((await screen(ls[0]!)).hafiz[0]!.id).toBe(ids[2]);
  });

  it("ما لم يُسمَّع من مقطعٍ أُنهي مبكّراً يُكمَل عند غيره، وضغطةٌ على غير مقطعه تُرفض", async () => {
    const { m, ls, ids } = await scene(2, [3]);
    await start(m, ls, ids);
    const a = (await prisma.quranDayTurn.findFirstOrThrow()).listenerUserId;
    const first = ls.find((l) => l.id === a)!, other = ls.find((l) => l.id !== a)!;
    const dayId = (await look(m)).day!.id;
    const press = (hizb: number, id = randomUUID()) => ({ clientEventId: id, type: "ERROR", occurredAt: new Date().toISOString(), payload: { dayId, studentId: ids[0], hizb } });
    const far = press(5), foreign = press(1);
    expect(await recordQuranDay(first.id, [far])).toEqual({ rejected: [far.clientEventId] });
    expect(await recordQuranDay(other.id, [foreign])).toEqual({ rejected: [foreign.clientEventId] });
    await hear(first, { only: 1 });
    const now = (await screen(other)).hafiz[0]!;
    expect([...new Set(now.hizbs!.map((z) => z.juz))]).toEqual([1, 2]);
    expect(now.events!.map((e) => [e.hizb, e.mine])).toEqual([[1, false]]);
    expect((await screen(first)).hafiz).toEqual([]);
  });

  it("الغياب والانصراف والاستراحة: يعود الحافظ إلى الانتظار ويُشغَل المسمّع بغيره", async () => {
    const { m, ls, ids } = await scene(1, [2, 2]);
    await start(m, ls, ids);
    const at = async () => (await screen(ls[0]!)).hafiz[0]?.id;
    const first = (await at())!, second = ids.find((i) => i !== first)!;
    await attend(m, [first], "ABSENT");
    expect(await at()).toBe(second);
    await turnRoute(req(ls[0]!, { action: "break" }));
    expect(await at()).toBe(second); // يكمل من عنده
    await attend(m, [first]);
    await hear(ls[0]!);
    expect(await at()).toBeUndefined();
    await turnRoute(req(ls[0]!, { action: "back" }));
    expect(await at()).toBe(first);
    await board(m, ls[0]!, { status: "OFF" });
    expect((await look(m)).hafiz.find((h) => h.studentId === first)).toMatchObject({ status: "PRESENT", board: null });
    expect((await turnRoute(req(ls[0]!, { action: "back" }))).status).toBe(400); // يحضّره المشرف
  });

  it("إيقاف مسمّعٍ من البرنامج يعيد من عنده", async () => {
    const { m, ls, ids } = await scene(2, [2]);
    await start(m, ls, ids);
    const by = (await prisma.quranDayTurn.findFirstOrThrow()).listenerUserId;
    await setListenerStopped(m.id, by, true);
    await act(m, { action: "pause" }); await act(m, { action: "resume" });
    expect((await prisma.quranDayTurn.findFirstOrThrow({ where: { endedAt: null } })).listenerUserId).not.toBe(by);
  });

  it("ضغطتان معاً لا ترسلان حافظَين إلى لوحة ولا حافظاً إلى لوحتين", async () => {
    const { m, ls, ids } = await scene(3, [2, 2, 2, 2, 2]);
    await start(m, ls, ids);
    await Promise.all(ls.map((l) => hear(l)));
    const active = await prisma.quranDayTurn.findMany({ where: { endedAt: null } });
    expect(active).toHaveLength(2);
    expect(new Set(active.map((t) => t.studentId)).size).toBe(2);
    expect(await prisma.quranDayTurn.count()).toBe(5);
  });
});

describe("تحكّم المدير", () => {
  it("الإيقاف والاستئناف، والإرسال إلى لوحةٍ بعينها فارغةً أو مشغولة، والإعادة إلى الانتظار", async () => {
    const { m, ls, ids } = await scene(2, [6, 2, 2]);
    await start(m, ls, ids);
    const at = async (l: Person) => (await screen(l)).hafiz[0]?.id;
    const [x, y] = [await at(ls[0]!), await at(ls[1]!)];
    // نقل x إلى لوحة مشغولة: يصير التالي عليها، ولوحته يملؤها غيره.
    await act(m, { action: "send", studentId: x, listenerId: ls[1]!.id });
    const waiting = ids.find((i) => i !== x && i !== y)!;
    expect(await at(ls[0]!)).toBe(waiting);
    expect((await look(m)).hafiz.find((h) => h.studentId === x)!.pinned).not.toBeNull();
    await act(m, { action: "end", studentId: y });
    expect(await at(ls[1]!)).toBe(x);
    await act(m, { action: "pause" });
    await act(m, { action: "end", studentId: x });
    expect(await at(ls[1]!)).toBeUndefined();
    await act(m, { action: "send", studentId: y, listenerId: ls[1]!.id }); // والتوزيع موقوف
    expect(await at(ls[1]!)).toBe(y);
    await attend(m, [x!], "LEFT");
    expect(await act(m, { action: "send", studentId: x, listenerId: ls[1]!.id })).toMatchObject({ status: 400, body: { key: "quranDayCannotSend" } });
  });

  it("المشرف: حفّاظه وحدهم والإطلاق، ولا إيقاف ولا نقل ولا أرقام ولا إغلاق؛ وغيره ممنوع", async () => {
    const { m, ls, ids } = await scene(2, [2, 2]);
    const sup = await person([], "SUPERVISOR");
    await prisma.muddakirSupervision.create({ data: { studentId: ids[0]!, supervisorId: sup.id } });
    expect((await look(sup)).hafiz.map((h) => h.studentId)).toEqual([ids[0]]);
    expect((await attend(sup, [ids[1]!])).status).toBe(403);
    expect((await attend(sup, [ids[0]!])).status).toBe(200);
    await attend(m, [ids[1]!]);
    expect([(await board(sup, ls[0]!)).status, (await board(sup, ls[1]!)).status, (await act(sup, { action: "launch" })).status]).toEqual([200, 200, 200]);
    const boards = (await look(sup)).boards.map((b) => b.turn);
    expect(boards.filter((t) => t?.name)).toHaveLength(1);
    expect(boards.filter((t) => t && !t.name && !t.studentId)).toHaveLength(1);
    for (const body of [{ action: "pause" }, { action: "end", studentId: ids[0] }, { action: "send", studentId: ids[0], listenerId: ls[0]!.id }, { action: "board", listenerId: ls[0]!.id, number: 5 }]) expect((await act(sup, body)).status).toBe(403);
    expect((await dayPOST(req(sup, { action: "close" }))).status).toBe(403);
    for (const p of [ls[0]!, await person([], "ADMIN"), await person([Role.TEACHER]), await person([Role.GUARDIAN])]) expect([(await liveGET(req(p))).status, (await act(p, { action: "launch" })).status]).toEqual([403, 403]);
    expect((await turnRoute(req(m, { action: "finish" }))).status).toBe(403);
  });
});

describe("الإغلاق", () => {
  it("يُعرض للإيقاف من حُضِّر غائباً وحده، ومن حضر ولم يدركه الدور حاضرٌ في سجلّه", async () => {
    const { m, ls, ids } = await scene(1, [2, 2, 2, 2]);
    await start(m, ls, ids.slice(0, 2));
    await attend(m, [ids[2]!], "ABSENT");
    expect((await closingPreview()).map((r) => r.studentId)).toEqual([ids[2]]);
    const dayId = (await look(m)).day!.id;
    await closeQuranDay(m.id, [ids[2]!]);
    expect((await prisma.quranDaySuspension.findMany()).map((s) => s.studentId)).toEqual([ids[2]]);
    expect(await prisma.quranDayTurn.count({ where: { endedAt: null } })).toBe(0);
    const records = await quranDayRecords(ids, true);
    expect(ids.map((id) => records.get(id)!.days[0]?.status)).toEqual(["ATTENDED", "ATTENDED", "ABSENT", undefined]);
    expect((await quranDayReport(dayId)).hafiz.map((h) => h.studentId).sort()).toEqual(ids.slice(0, 2).sort());
    // إعادة فتحه في يومه تُكمله بتحضيره.
    await dayPOST(req(m, { action: "open" }));
    expect((await look(m)).day!.id).toBe(dayId);
    expect(await prisma.quranDayTurn.count({ where: { endedAt: null } })).toBe(1);
  });
});
