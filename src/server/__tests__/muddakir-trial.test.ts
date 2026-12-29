import { Gender, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as GET_MINE, POST as POST_MINE } from "@/app/api/muddakir/trial/route";
import { GET as GET_ADMIN } from "@/app/api/muddakir/trial/manage/route";
import { makkahDayDate } from "@/lib/makkah-day";
import { rankProgram } from "../display/ranking";
import { standings } from "../family";
import { getPublicCertificate } from "../certificate-verify";
import { assignSupervisor, enrollInMuddakir } from "../muddakir-enrollment";
import { answerWeek, audioMime, brokeOff, countTrials, heardWelcome, heavyAlerts, manageTrial, myTrial, nearStation, questionNo, readTrialChat, seeHeavy, sendTrialChat, trialPage, uploadWelcome, welcomeAudio, writeLetter } from "../muddakir-trial";
import { endTrial, inTrialIds } from "../muddakir-trial-period";
import { mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser, seedHizbBoundaries, seedMushafFaces } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const DAY = 86_400_000, NOW = new Date(), ERR = expect.any(Error);
const later = (n: number) => new Date(NOW.getTime() + n * DAY);
const shift = (n: number) => makkahDayDate(later(n));
const self = (id: string) => ({ id, impersonating: false });
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(97, 7)]);

async function scaffold() {
  const mud = await createProgram(prisma, ProgramKey.MUDDAKIR);
  await prisma.setting.createMany({ data: Object.entries({ tracks: [1, 2, 3], ribatWindowDays: { "1": 20, "2": 15, "3": 10 }, meetingDay: "WEDNESDAY", maxHafizPerSupervisor: 4, reviewCycleDays: 7 }).map(([key, value]) => ({ programId: mud.id, key, value })) });
  await Promise.all([seedMushafFaces(prisma), seedHizbBoundaries(prisma)]);
  const manager = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER], authId: "tr-m" }), sup = await createUser(prisma, { roles: [Role.ARIF], authId: "tr-s" }), stranger = await createUser(prisma, { roles: [Role.ARIF], authId: "tr-x" });
  const hafiz = async (supervised = true) => {
    const { student, user } = await createStudent(prisma);
    await enrollInMuddakir({ studentId: student.id, actorId: manager.id, ...(supervised ? { supervisorId: sup.id } : {}) });
    return { id: student.id, userId: user.id, name: user.nameAsInId };
  };
  const [fresh, old, third] = [await hafiz(), await hafiz(), await hafiz(false)];
  for (const h of [old, third]) await endTrial(h.id, manager.id);
  return { mud, manager, sup, stranger, fresh, old, third };
}
type S = Awaited<ReturnType<typeof scaffold>>;
const pair = (s: S, companionId = s.old.id) => manageTrial(s.manager.id, { action: "companion", studentId: s.fresh.id, companionId });

describe("الحساب", () => {
  it("المحطّة القريبة دائماً خلال أسبوعين، ولا تتجاوز المرحلة", () => {
    for (let m = 0; m < 100; m++) for (const track of [1, 2, 3]) expect(nearStation({ stage: 1, memorized: m, total: 100 }, track).near!.days).toBeLessThanOrEqual(14);
    expect(nearStation({ stage: 1, memorized: 4, total: 100 }, 1).near).toEqual({ faces: 10, left: 6, days: 6 });
    expect(nearStation({ stage: 1, memorized: 98, total: 104 }, 2).near).toEqual({ faces: 100, left: 2, days: 1 });
    expect(nearStation({ stage: 1, memorized: 104, total: 104 }, 1).near).toBeNull();
  });

  it("انقطع: ثلاثة أيّامٍ بلا وردٍ ولا عذر، ولم يُتمّ اليوم", () => {
    const m = (...s: string[]) => s.map((status, i) => ({ date: `2026-12-${String(10 + i).padStart(2, "0")}`, status }));
    const of = (...s: string[]) => brokeOff(m(...s), "2026-12-10", `2026-12-${9 + s.length}`);
    expect(of("COMPLETE", "SHORTFALL", "SHORTFALL", "SHORTFALL", "OPEN")).toBe(true);
    expect(of("COMPLETE", "SHORTFALL", "SHORTFALL", "OPEN")).toBe(false);
    expect(of("SHORTFALL", "SHORTFALL", "SHORTFALL", "COMPLETE")).toBe(false); // عاد اليوم
    expect(of("SHORTFALL", "SHORTFALL", "EXCUSED", "SHORTFALL", "OPEN")).toBe(true); // العذر لا يُحسب ولا يقطع
    expect(of("EXCUSED", "EXCUSED", "EXCUSED", "OPEN")).toBe(false);
    expect(brokeOff([], "2026-12-10", "2026-12-13")).toBe(true); // لم يبدأ أصلاً
    expect(brokeOff([], "2026-12-10", "2026-12-12")).toBe(false);
  });

  it("السؤال: في اليوم الخامس، ثمّ كلّ سبعة أيّام", () => {
    const at = (d: number) => questionNo("2026-12-01", `2026-12-${String(d).padStart(2, "0")}`);
    expect(at(4)).toBeNull();
    expect(at(5)).not.toBeNull();
    expect(at(11)).toBe(at(5));
    expect(at(12)).toBe(at(5)! + 7);
  });
});

describe("المستجدّ", () => {
  it("تبدأ مع إلحاقه وتنتهي وحدها، ولا يظهر فيها في الترتيب ونقاطه محسوبة", async () => {
    const s = await scaffold();
    expect(await inTrialIds()).toEqual(new Set([s.fresh.id]));
    expect(await countTrials()).toBe(1);
    const item = await prisma.pointItem.create({ data: { nameAr: "بند", value: 5, grantSource: "ADMIN" } });
    for (const h of [s.fresh, s.old]) await prisma.pointTransaction.create({ data: { studentId: h.id, pointItemId: item.id, amount: 5, grantSource: "ADMIN" } });
    expect((await rankProgram(s.mud.id)).map((r) => r.studentId)).not.toContain(s.fresh.id);
    const [mine] = await standings(s.fresh.id, new Map());
    expect(mine!.rank).toBeNull();
    const row = await prisma.muddakirTrial.findUniqueOrThrow({ where: { studentId: s.fresh.id } });
    expect([row.startsOn, row.endsOn].map((d) => d.toISOString().slice(0, 10))).toEqual([shift(0), shift(27)]);
    expect((await inTrialIds(prisma, later(27))).size).toBe(1);
    expect((await inTrialIds(prisma, later(28))).size).toBe(0);
    await enrollInMuddakir({ studentId: s.fresh.id, actorId: s.manager.id }); // لا تتكرّر
    expect(await prisma.muddakirTrial.count({ where: { studentId: s.fresh.id } })).toBe(1);
  });

  it("موضعه ومحطّته، والسؤال مرّةً في الأسبوع، والثقيل ينبّه مشرفه وحده", async () => {
    const s = await scaffold(), me = self(s.fresh.userId);
    expect((await myTrial(me)).trial).toMatchObject({ day: 1, days: 28, question: null, week: 0, companion: null, road: { stage: 1, memorized: 0, near: { faces: 10, left: 10, days: 10 } } });
    await expect(answerWeek(me, "HEAVY")).rejects.toEqual(ERR);
    const now = later(5);
    expect((await myTrial(me, prisma, now)).trial!.question).not.toBeNull();
    await expect(answerWeek(me, "BAD", prisma, now)).rejects.toEqual(ERR);
    await answerWeek(me, "HEAVY", prisma, now);
    await answerWeek(me, "EASY", prisma, now); // الأوّل هو الجواب
    expect((await myTrial(me, prisma, now)).trial!.question).toBeNull();
    expect((await myTrial(me, prisma, later(12))).trial!.question).not.toBeNull();
    const [alert] = await heavyAlerts(s.sup.id, prisma, now);
    expect(alert).toMatchObject({ name: s.fresh.name });
    expect(await heavyAlerts(s.stranger.id, prisma, now)).toEqual([]);
    await seeHeavy({ id: s.stranger.id, roles: [Role.ARIF] }, alert!.id);
    expect(await heavyAlerts(s.sup.id, prisma, now)).toHaveLength(1);
    await seeHeavy({ id: s.sup.id, roles: [Role.ARIF] }, alert!.id);
    expect(await heavyAlerts(s.sup.id, prisma, now)).toEqual([]);
  });

  it("رسالته لا يراها غيره، وتظهر إذا انقطع ثلاثة أيّام", async () => {
    const s = await scaffold(), me = self(s.fresh.userId), text = "سرّ لا يراه غيري";
    await writeLetter(me, text);
    expect((await myTrial(me)).letter).toEqual({ text, show: false });
    expect((await myTrial(me, prisma, later(2))).letter!.show).toBe(false);
    expect((await myTrial(me, prisma, later(3))).letter).toEqual({ text, show: true });
    expect((await myTrial({ ...me, impersonating: true }, prisma, later(3))).letter).toBeNull();
    await expect(writeLetter({ ...me, impersonating: true }, "x")).rejects.toEqual(ERR);
    await pair(s);
    const seen = [await trialPage(), await myTrial(self(s.old.userId)), await heavyAlerts(s.sup.id), await prisma.event.findMany(), await prisma.auditLog.findMany()];
    expect(JSON.stringify(seen)).not.toContain(text);
    await expect(writeLetter(me, "ا".repeat(1001))).rejects.toEqual(ERR);
    await writeLetter(me, "");
    expect((await myTrial(me)).letter).toEqual({ text: null, show: false });
  });

  it("الشهادة بعد آخر يوم، مرّةً واحدة؛ ومن أُنهيت فترته لا شهادة له", async () => {
    const s = await scaffold(), me = self(s.fresh.userId);
    expect((await myTrial(me, prisma, later(27))).certificateId).toBeNull();
    expect((await myTrial({ ...me, impersonating: true }, prisma, later(28))).certificateId).toBeNull();
    const [a, b] = await Promise.all([myTrial(me, prisma, later(28)), myTrial(me, prisma, later(28))]);
    expect(a.trial).toBeNull();
    expect(a.certificateId).toBeTruthy();
    expect(b.certificateId).toBe(a.certificateId);
    const [cert, ...rest] = await prisma.certificate.findMany();
    expect(rest).toEqual([]);
    expect(JSON.stringify(await getPublicCertificate(cert!.verifyToken))).toContain("الفترة التجريبية");
    expect((await myTrial(self(s.old.userId), prisma, later(28))).certificateId).toBeNull();
  });
});

describe("رفيق البداية", () => {
  it("اسمه وحده يصل الرفيق، والمحادثة لهما وحدهما، والتذكير كلّ أسبوع", async () => {
    const s = await scaffold(), me = self(s.fresh.userId), him = self(s.old.userId);
    await pair(s);
    const mine = await myTrial(him);
    const { chat } = mine.companionOf[0]!;
    expect(mine.companionOf).toEqual([{ chat, name: s.fresh.name, fresh: 0, remind: true }]);
    await sendTrialChat(him, chat, "أهلاً بك");
    expect((await myTrial(him)).companionOf[0]!.remind).toBe(false);
    expect((await myTrial(him, prisma, later(7))).companionOf[0]!.remind).toBe(true);
    expect((await myTrial(me)).trial!.companion).toEqual({ chat, name: s.old.name, fresh: 1 });
    expect((await readTrialChat(me, chat)).lines).toMatchObject([{ mine: false, body: "أهلاً بك" }]);
    expect((await myTrial(me)).trial!.companion!.fresh).toBe(0);
    for (const who of [self(s.third.userId), self(s.manager.id), { ...me, impersonating: true }]) await expect(readTrialChat(who, chat)).rejects.toEqual(ERR);
    await expect(sendTrialChat(self(s.third.userId), chat, "x")).rejects.toEqual(ERR);
    await expect(sendTrialChat(me, chat, "x", prisma, later(28))).rejects.toEqual(ERR); // انتهت الفترة
    await pair(s, s.third.id); // رفيقٌ آخر: محادثةٌ جديدة
    await expect(readTrialChat(him, chat)).rejects.toEqual(ERR);
    expect((await readTrialChat(me, (await myTrial(me)).trial!.companion!.chat)).lines).toEqual([]);
  });

  it("لا يكون نفسه ولا مستجدّاً ولا من غير جنسه", async () => {
    const s = await scaffold();
    await expect(pair(s, s.fresh.id)).rejects.toEqual(ERR);
    await manageTrial(s.manager.id, { action: "start", studentId: s.third.id });
    await expect(pair(s, s.third.id)).rejects.toEqual(ERR);
    await prisma.user.update({ where: { id: s.old.userId }, data: { gender: Gender.FEMALE } });
    await prisma.user.update({ where: { id: s.fresh.userId }, data: { gender: Gender.MALE } });
    await expect(pair(s)).rejects.toEqual(ERR);
    expect((await trialPage()).rows.find((r) => r.studentId === s.fresh.id)!.options).toEqual([]);
  });
});

describe("الإدارة", () => {
  it("المدّة تسري على من يلتحق بعدها، والبدء والإنهاء للمدير", async () => {
    const s = await scaffold();
    for (const days of [13, 91, 20.5, "30"]) await expect(manageTrial(s.manager.id, { action: "days", days })).rejects.toEqual(ERR);
    await manageTrial(s.manager.id, { action: "days", days: 30 });
    await expect(manageTrial(s.manager.id, { action: "start", studentId: s.fresh.id })).rejects.toEqual(ERR);
    await manageTrial(s.manager.id, { action: "start", studentId: s.old.id });
    const page = await trialPage();
    expect(page.days).toBe(30);
    expect(page.rows.find((r) => r.studentId === s.old.id)).toMatchObject({ state: "live", endsOn: shift(29) });
    expect(page.rows.find((r) => r.studentId === s.fresh.id)).toMatchObject({ endsOn: shift(27) });
    await manageTrial(s.manager.id, { action: "end", studentId: s.old.id });
    expect((await inTrialIds()).has(s.old.id)).toBe(false);
  });

  it("صوت الشيخ: mp3 وm4a وحدهما، وبأجزائه، ويُستبدل ويُزال", async () => {
    const s = await scaffold(), me = self(s.fresh.userId);
    expect(audioMime(Buffer.concat([Buffer.alloc(4), Buffer.from("ftypM4A "), Buffer.alloc(8)]))).toBe("audio/mp4");
    expect(audioMime(Buffer.from("OggS0000000000"))).toBeNull();
    await expect(uploadWelcome(s.manager.id, Buffer.from("OggS0000000000"))).rejects.toEqual(ERR);
    await expect(uploadWelcome(s.manager.id, Buffer.concat([MP3, Buffer.alloc(4 * 1024 * 1024)]))).rejects.toEqual(ERR);
    const first = await uploadWelcome(s.manager.id, MP3), { id } = await uploadWelcome(s.manager.id, MP3);
    expect((await welcomeAudio(first.id, null)).status).toBe(404);
    expect((await myTrial(me))).toMatchObject({ welcomeId: id, trial: { welcomeHeard: false } });
    await heardWelcome(me);
    expect((await myTrial(me)).trial!.welcomeHeard).toBe(true);
    const part = await welcomeAudio(id, "bytes=0-1");
    expect([part.status, part.headers.get("content-range"), Buffer.from(await part.arrayBuffer()).toString()]).toEqual([206, "bytes 0-1/100", "ID"]);
    expect((await welcomeAudio(id, "bytes=90-")).headers.get("content-length")).toBe("10");
    expect((await welcomeAudio(id, "bytes=200-")).status).toBe(416);
    expect((await welcomeAudio(id, null)).headers.get("content-type")).toBe("audio/mpeg");
    await manageTrial(s.manager.id, { action: "unwelcome" });
    expect((await myTrial(me)).welcomeId).toBeNull();
  });

  it("المسارات: الصفحة للمدير وحده، والمشرف لا يفتحها", async () => {
    const s = await scaffold();
    const req = async (sub: string, url = "http://t/api", init: RequestInit = {}) => new Request(url, { ...init, headers: { authorization: `Bearer ${await mintJwt(sub)}` } });
    expect((await GET_ADMIN(await req("tr-m"))).status).toBe(200);
    expect((await GET_ADMIN(await req("tr-s"))).status).toBe(403);
    expect((await GET_MINE(await req("tr-s"))).status).toBe(403); // ليس حافظاً
    expect(await (await GET_MINE(await req("tr-s", "http://t/api?alerts=1"))).json()).toEqual({ alerts: [] });
    expect((await POST_MINE(await req("tr-s", "http://t/api", { method: "POST", body: JSON.stringify({ action: "constructor" }) }))).status).toBeGreaterThanOrEqual(400);
    await assignSupervisor({ studentId: s.third.id, supervisorId: s.sup.id, actorId: s.manager.id });
  });
});
