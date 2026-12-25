import { randomUUID } from "node:crypto";
import { MuddakirStaffRole, ProgramKey, Role, StageKind, StudentState } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET, POST } from "@/app/api/mushaf/marks/route";
import { makkahDayDate } from "@/lib/muddakir";
import { finishAttempt, openAttempt } from "../hasad-cases";
import { stepOfAyah } from "../hasad-scope";
import { markMeeting, markRecitation, reviewSpot, studentSpots } from "../mushaf-marks";
import { examinerErrors } from "../mushaf-mark-store";
import { assignSupervisor, enrollInMuddakir } from "../muddakir-enrollment";
import { assignToListener } from "../muddakir-listeners";
import { openQuranDay, recordQuranDay } from "../quran-day";
import { mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser, seedHizbBoundaries, seedMushafFaces } from "../testing/factories";
import { openPastAttendanceDays, prisma, resetDb } from "../testing/helpers";
import { getStudentErrorTally } from "../weakness-map";

beforeEach(async () => { await resetDb(); await openPastAttendanceDays(); });
afterAll(() => prisma.$disconnect());

const DAY = "2026-01-20";
let seq = 0;
async function person(roles: Role[] = []) {
  const authId = `mushaf-${++seq}`;
  const user = await createUser(prisma, { roles, authId });
  return { id: user.id, headers: { authorization: `Bearer ${await mintJwt(authId)}`, "content-type": "application/json" } };
}
const see = async (h: HeadersInit, studentId: string) => (await GET(new Request(`http://t/?studentId=${studentId}`, { headers: h }))).status;
const send = (h: HeadersInit, body: object) => POST(new Request("http://t/", { method: "POST", headers: h, body: JSON.stringify(body) }));

/** حلقة مراقي بمعلّمها وطالبها، ومقطعٌ متقنٌ من سورة الأعلى. */
async function maraqi() {
  const program = await createProgram(prisma, ProgramKey.MARAQI);
  const main = await prisma.stage.create({ data: { programId: program.id, kind: StageKind.MAIN_STAGE, ordinal: 1, nameAr: "الأولى" } });
  const h60 = await prisma.stage.create({ data: { programId: program.id, kind: StageKind.SUB_STAGE, ordinal: 1, nameAr: "ح60", parentId: main.id, hizbNumber: 60, fromSurah: 87, fromAyah: 1, toSurah: 114, toAyah: 6 } });
  const circle = await prisma.circle.create({ data: { nameAr: "حلقة", timeSlot: "MAGHRIB", gender: "MALE", programId: program.id } });
  const teacher = await person([Role.TEACHER]);
  await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: teacher.id } });
  const { user, student } = await createStudent(prisma);
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: program.id } });
  await prisma.student.update({ where: { id: student.id }, data: { state: StudentState.IN_MARAQI } });
  const seg = (surah: number, day: number) => prisma.dailySession.create({ data: { studentId: student.id, circleId: circle.id, date: new Date(Date.UTC(2026, 0, day)), hifzFromSurah: surah, hifzFromAyah: 1, hifzToSurah: surah, hifzToAyah: 5, hifzAttempts: 1, hifzMastered: true, hifzTeacherId: teacher.id } });
  const unit = await seg(87, 10);
  return { teacher, user, student, unit, h60, circle };
}
const at = (surah: number, ayah: number, word = 1) => ({ surah, ayah, word });

describe("التسميع اليوميّ", () => {
  it("كلّ «خطأ» يُعدّ في وحدته مرّةً، وإزالته تنقصه، والتردّد لا يُعدّ، والإعادة لا تكرّر", async () => {
    const { teacher, student, unit } = await maraqi();
    const mark = (pos: ReturnType<typeof at>, kind: "ERROR" | "HESITATION" | null) => markRecitation({ actorId: teacher.id, studentId: student.id, date: DAY, source: "TARSEEKH", sessionId: unit.id, pos, kind });
    const errors = () => prisma.reviewError.count({ where: { sessionId: unit.id } });
    expect((await mark(at(87, 2), "HESITATION")).count).toBe(0);
    expect((await mark(at(87, 3), "ERROR")).count).toBe(1);
    expect((await mark(at(87, 3), "ERROR")).count).toBe(1);
    expect(await errors()).toBe(1);
    // الحكم ٥ كما هو: الثاني يعيد المقطع إلى الجديد، وإزالته في اليوم نفسه ترفعه.
    expect(await mark(at(87, 4), "ERROR")).toMatchObject({ count: 2, reverted: true });
    expect(await mark(at(87, 4), null)).toMatchObject({ count: 1, undidRevert: true });
    expect((await mark(at(87, 3), null)).count).toBe(0);
    expect(await errors()).toBe(0);
    expect(await prisma.mushafMark.count({ where: { removedAt: null } })).toBe(1); // التردّد
  });

  it("ما أُدخل بالزرّ بلا موضعٍ لا يضيع بالتظليل", async () => {
    const { teacher, student, unit } = await maraqi();
    await prisma.reviewError.create({ data: { sessionId: unit.id, recordedBy: teacher.id, date: new Date(`${DAY}T00:00:00Z`) } });
    const base = { actorId: teacher.id, studentId: student.id, date: DAY, source: "MURAJAAH" as const, sessionId: unit.id, pos: at(87, 1) };
    expect((await markRecitation({ ...base, kind: "HESITATION" })).count).toBe(1);
    expect((await markRecitation({ ...base, kind: "ERROR" })).count).toBe(2);
  });

  it("موضعٌ خارج الوحدة أو غير صالح يُرفض، والحفظ يُحفظ موضعه بلا عدّ", async () => {
    const { teacher, student, unit } = await maraqi();
    await expect(markRecitation({ actorId: teacher.id, studentId: student.id, date: DAY, source: "TARSEEKH", sessionId: unit.id, pos: at(88, 1), kind: "ERROR" })).rejects.toThrow();
    const body = { action: "recite", studentId: student.id, date: DAY, source: "HIFZ", kind: "ERROR" };
    expect((await send(teacher.headers, { ...body, ...at(87, 99) })).status).toBe(400);
    const ok = await send(teacher.headers, { ...body, ...at(88, 1) });
    expect([ok.status, await ok.json()]).toEqual([200, { count: null }]);
    expect(await prisma.reviewError.count()).toBe(0);
    expect(await getStudentErrorTally(student.id)).toMatchObject([{ surah: 88, ayah: 1, count: 1 }]); // تغذّي خريطة الضعف
  });

  it("من ليس معلّم الطالب لا يسجّل عليه", async () => {
    const { student } = await maraqi();
    const other = await person([Role.TEACHER]);
    expect((await send(other.headers, { action: "recite", studentId: student.id, date: DAY, source: "HIFZ", kind: "ERROR", ...at(88, 1) })).status).toBe(403);
    expect(await prisma.mushafMark.count()).toBe(0);
  });
});

describe("مواضع الأخطاء", () => {
  it("تُجمع بالتكرار، والسابق ما قبل اليوم، والمراجعة تنتهي بخطأٍ جديد", async () => {
    const { teacher, student, user } = await maraqi();
    const mark = (date: string) => markRecitation({ actorId: teacher.id, studentId: student.id, date, source: "HIFZ", sessionId: null, pos: at(88, 2, 4), kind: "ERROR" });
    await mark("2026-01-19");
    await mark(DAY);
    const all = await studentSpots(student.id, null);
    expect(all.spots).toMatchObject([{ surah: 88, ayah: 2, word: 4, page: 592, kind: "ERROR", times: 2, last: DAY, reviewed: null }]);
    const during = await studentSpots(student.id, DAY);
    expect(during.spots).toMatchObject([{ times: 1, last: "2026-01-19" }]);
    expect(during.today).toMatchObject([{ surah: 88, ayah: 2, word: 4, kind: "ERROR", source: "HIFZ" }]);

    await reviewSpot(user.id, student.id, at(88, 2, 4));
    await reviewSpot(user.id, student.id, at(88, 2, 4));
    expect(await prisma.mushafReview.count()).toBe(1);
    expect((await studentSpots(student.id, null)).spots[0]!.reviewed).toBe(makkahDayDate(new Date()));
    await mark("2026-01-21");
    expect((await studentSpots(student.id, null)).spots[0]!.reviewed).toBeNull();
    await expect(reviewSpot(user.id, student.id, at(88, 9))).rejects.toThrow();
  });

  it("يراها الطالب ووليّ أمره ومعلّمه والإدارة، ولا يراها غيرهم", async () => {
    const { teacher, student } = await maraqi();
    const [manager, guardian, stranger, otherTeacher] = [await person([Role.CIRCLE_MANAGER]), await person([Role.GUARDIAN]), await person([Role.GUARDIAN]), await person([Role.TEACHER])];
    await prisma.guardianLink.create({ data: { guardianId: guardian.id, studentId: student.id, status: "ACTIVE" } });
    const self = await person();
    const mine = await prisma.student.create({ data: { userId: self.id } });
    expect(await see(self.headers, "me")).toBe(200);
    expect(await see(self.headers, mine.id)).toBe(200);
    for (const p of [teacher, manager, guardian]) expect(await see(p.headers, student.id)).toBe(200);
    for (const p of [self, stranger, otherTeacher]) expect(await see(p.headers, student.id)).toBe(403);
    expect((await send(stranger.headers, { action: "review", studentId: student.id, ...at(88, 1) })).status).toBe(403);
    expect(await see(guardian.headers, "me")).toBe(400);
  });
});

describe("الحصاد", () => {
  it("ما ظُلِّل يُحفظ بموضعه مع الحصاد، والعدّ على حاله، ولا يتكرّر في الخريطة", async () => {
    const { student, h60 } = await maraqi();
    await seedMushafFaces(prisma);
    await prisma.maraqiPlacement.create({ data: { studentId: student.id, reachedSurah: 87, reachedAyah: 19 } });
    const c = await prisma.hasadCase.create({ data: { studentId: student.id, kind: "HIZB", refId: h60.id, hizbIds: [h60.id] } });
    const reciter = await person([Role.RECITER]);
    const examiner = { id: reciter.id, roles: [Role.RECITER] };
    expect(await see(reciter.headers, student.id)).toBe(200);
    const v = await openAttempt(examiner, c.id, prisma);
    const step = stepOfAyah(v.steps, 88, 2);
    const r = await finishAttempt(examiner, c.id, {
      attemptId: v.attemptId, position: v.steps.length - 1,
      findings: {
        errors: [{ step, errorType: "WORD", surah: 88, ayah: 2, word: 3 }, { step, errorType: "WORD", surah: 88, ayah: 2 }],
        hesitations: [{ step }, { step, surah: 88, ayah: 5, word: 1 }],
      },
    }, prisma);
    expect(r).toMatchObject({ totalErrors: 2, rank: "PASS" });
    const { spots } = await studentSpots(student.id, null);
    expect(spots.map((s) => [s.ayah, s.word, s.kind, s.times]).sort()).toEqual([[2, 0, "ERROR", 1], [2, 3, "ERROR", 1], [5, 1, "HESITATION", 1]]);
    expect(await getStudentErrorTally(student.id)).toMatchObject([{ surah: 88, ayah: 2, count: 2 }]);
  });
});

describe("المُدَّكِر", () => {
  async function hafiz() {
    await createProgram(prisma, ProgramKey.MUDDAKIR);
    const { student } = await createStudent(prisma);
    await enrollInMuddakir({ studentId: student.id, actorId: "m" });
    const sup = await person();
    await prisma.muddakirStaff.create({ data: { userId: sup.id, role: MuddakirStaffRole.SUPERVISOR, assignedBy: "m" } });
    await assignSupervisor({ studentId: student.id, supervisorId: sup.id, actorId: sup.id }, prisma);
    await prisma.mushafLine.createMany({ data: [
      { page: 50, lineNo: 3, startSurah: 3, startAyah: 1, endSurah: 3, endAyah: 3 }, { page: 50, lineNo: 4, startSurah: 3, startAyah: 3, endSurah: 3, endAyah: 4 },
      { page: 1, lineNo: 1, startSurah: 1, startAyah: 1, endSurah: 1, endAyah: 1 }, { page: 1, lineNo: 2, startSurah: 1, startAyah: 2, endSurah: 1, endAyah: 2 },
    ] });
    return { student, sup };
  }

  it("لقاء المشرف: «خطأ» يفتح علاجاً بسطره، والتردّد لا، وإزالته تلغي ما فتحته وحده", async () => {
    const { student, sup } = await hafiz();
    const mark = (pos: ReturnType<typeof at>, line: number, kind: "ERROR" | "HESITATION" | null) => markMeeting({ actorId: sup.id, studentId: student.id, pos, line, kind });
    const open = async () => (await prisma.muddakirError.findMany({ where: { studentId: student.id, resolvedAt: null }, orderBy: [{ page: "asc" }, { lineNo: "asc" }] })).map((e) => [e.page, e.lineNo, e.source]);
    await mark(at(3, 3, 2), 4, "ERROR");
    await mark(at(3, 4, 1), 4, "ERROR"); // السطر نفسه: علاجٌ واحد
    await mark(at(1, 2, 1), 3, "ERROR"); // الصفحة الأولى: السطر من الآية
    await mark(at(3, 1, 1), 3, "HESITATION");
    expect(await open()).toEqual([[1, 2, "SUPERVISOR"], [50, 4, "SUPERVISOR"]]);
    await mark(at(3, 3, 2), 4, null);
    expect(await open()).toHaveLength(2);
    await mark(at(3, 4, 1), 4, null);
    expect(await open()).toEqual([[1, 2, "SUPERVISOR"]]);
    // ما فتحه غير المصحف لا تلغيه علامة.
    await prisma.muddakirError.create({ data: { studentId: student.id, page: 50, lineNo: 3, source: "RIBAT", openedOn: new Date() } });
    await mark(at(3, 2, 1), 3, "ERROR");
    await mark(at(3, 2, 1), 3, null);
    expect(await open()).toEqual([[1, 2, "SUPERVISOR"], [50, 3, "RIBAT"]]);
    expect(await see(sup.headers, student.id)).toBe(200);
    const other = await person();
    await prisma.muddakirStaff.create({ data: { userId: other.id, role: MuddakirStaffRole.SUPERVISOR, assignedBy: "m" } });
    expect(await see(other.headers, student.id)).toBe(403);
    await expect(markMeeting({ actorId: other.id, studentId: student.id, pos: at(3, 1), line: 3, kind: "ERROR" })).rejects.toThrow();
  });

  it("المختبِر: الخطأ يدخل العلاج، والتردّد يُحفظ موضعه فقط، وما أُدخل باليد كما هو", async () => {
    const { student, sup } = await hafiz();
    const out = await examinerErrors(prisma, student.id, sup.id, [
      { page: 50, lineNo: 4, ...at(3, 3), kind: "ERROR" }, { page: 50, lineNo: 3, ...at(3, 1), kind: "HESITATION" }, { page: 7, lineNo: 2 },
    ], makkahDayDate(new Date()));
    expect(out).toEqual([{ page: 50, lineNo: 4 }, { page: 7, lineNo: 2 }]);
    expect(await prisma.mushafMark.count({ where: { studentId: student.id, source: "EXAMINER" } })).toBe(2);
  });

  it("اليوم القرآنيّ: الموضع مع الضغطة، ومن لم يستدرك فخطأ، والتراجع يزيله", async () => {
    await Promise.all([seedMushafFaces(prisma), seedHizbBoundaries(prisma)]);
    const { student } = await hafiz();
    await prisma.muddakirFace.createMany({ data: [1, 2, 3].map((page) => ({ studentId: student.id, page, state: "IN_REVIEW" as const })) });
    const l = await person();
    await prisma.muddakirListener.create({ data: { userId: l.id, inviteId: "i" } });
    await assignToListener(l.id, l.id, [student.id]);
    const dayId = await openQuranDay("m");
    const press = async (type: string, extra: object = {}) => {
      const e = { clientEventId: randomUUID(), type, occurredAt: new Date().toISOString(), payload: { dayId, studentId: student.id, hizb: 1, ...extra } };
      expect((await recordQuranDay(l.id, [e])).rejected).toEqual([]);
      return e.clientEventId;
    };
    const live = async () => (await prisma.mushafMark.findMany({ where: { removedAt: null }, orderBy: { ayah: "asc" } })).map((m) => [m.ayah, m.kind]);
    const err = await press("ERROR", { text: "2:3:1" });
    const doubt = await press("DOUBT", { text: "2:4:2" });
    await press("ERROR", { text: "2:999:1" }); // موضعٌ فاسد: تُحفظ الضغطة بلا موضع
    expect(await live()).toEqual([[3, "ERROR"], [4, "HESITATION"]]);
    await press("MISSED", { targetId: doubt });
    await press("UNDO", { targetId: err });
    expect(await live()).toEqual([[4, "ERROR"]]);
    expect(await see(l.headers, student.id)).toBe(200);
  });
});
