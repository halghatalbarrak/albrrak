import { ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { ingestEvents, type DeviceEvent } from "../muddakir-events";
import { enrollInMuddakir, assignSupervisor } from "../muddakir-enrollment";
import { applyDueTrackChange, latestTrackRequest, recomputeTreatmentAndWeak } from "../muddakir-day";
import {
  confirmWeekRegularity,
  markHeard,
  meetingWeek,
  recordSupervisorError,
  reverseWeekGrants,
  setReviewCycleDays,
  supervisorDashboard,
  supervisorHafizDetail,
} from "../muddakir-supervisor";
import { changeTrack, decideTrack } from "../muddakir-track";
import { getBalance } from "../economy";
import { prisma, resetDb } from "../testing/helpers";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const NOW = new Date("2026-05-13T09:00:00.000Z"); // أربعاء — يوم اللقاء بتوقيت مكّة
const { weekStart } = meetingWeek(NOW, "WEDNESDAY"); // 2026-05-07 .. 2026-05-13
const MS_DAY = 86_400_000;
const dayPlus = (d: string, n: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * MS_DAY).toISOString().slice(0, 10);
const at = (d: string, s = 0) => `${d}T08:00:${String(s).padStart(2, "0")}.000Z`; // داخل يوم مكّة d
const dval = (d: string) => new Date(`${d}T00:00:00.000Z`);
const ev = (clientEventId: string, type: string, occurredAt: string, payload?: Record<string, unknown>): DeviceEvent => ({ clientEventId, type, occurredAt, payload });

async function scaffold(settings: Record<string, unknown> = {}) {
  const mud = await createProgram(prisma, ProgramKey.MUDDAKIR);
  const def: Record<string, unknown> = {
    newReps: 5, firstCleanReps: 3, yesterdayReps: 10, ribatWindowDays: { "1": 20, "2": 15, "3": 10 },
    reviewCycleDays: 7, tracks: [1, 2, 3], treatmentLineReps: 3, treatmentCleanSessions: 2,
    weakFaceThreshold: null, meetingDay: "WEDNESDAY", maxHafizPerSupervisor: 4, monthlyExcuseLimit: null, ...settings,
  };
  await prisma.setting.createMany({ data: Object.entries(def).map(([key, value]) => ({ programId: mud.id, key, value: value as never })) });
  const other = await createProgram(prisma, ProgramKey.MARAQI);
  const circle = await createCircle(prisma, other.id);
  const { user, student } = await createStudent(prisma);
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: other.id } });
  await enrollInMuddakir({ studentId: student.id, actorId: user.id });
  const supUser = await createUser(prisma, { roles: [Role.ARIF] });
  await assignSupervisor({ studentId: student.id, supervisorId: supUser.id, actorId: supUser.id }, prisma);
  return { mud, student, user, supUser };
}

describe("تسميع الوجه (§4.2/§6)", () => {
  it("markHeard: IN_RIBAT → HEARD، وتجاوزُ النافذة بعدها ⟵ IN_REVIEW", async () => {
    const { student, supUser } = await scaffold();
    // وجهٌ قديمٌ (تجاوز نافذة المسار ١ = ٢٠ يومًا) في الربط.
    const old = dayPlus(weekStart, -30);
    await prisma.muddakirFace.create({ data: { studentId: student.id, page: 50, state: "IN_RIBAT", firstMemorizedOn: dval(old) } });
    const r = await markHeard({ actorUserId: supUser.id, studentId: student.id, page: 50 }, prisma, NOW);
    expect(r.heard).toBe(true);
    // سُمِع فتجاوز النافذة ⟵ IN_REVIEW (markHeard يشغّل transitionReviewStates).
    expect((await prisma.muddakirFace.findFirstOrThrow({ where: { studentId: student.id, page: 50 } })).state).toBe("IN_REVIEW");
  });

  it("وجهٌ حديثٌ يُسمَع فيبقى HEARD (لم يتجاوز النافذة)", async () => {
    const { student, supUser } = await scaffold();
    await prisma.muddakirFace.create({ data: { studentId: student.id, page: 51, state: "IN_RIBAT", firstMemorizedOn: dval(weekStart) } });
    await markHeard({ actorUserId: supUser.id, studentId: student.id, page: 51 }, prisma, NOW);
    expect((await prisma.muddakirFace.findFirstOrThrow({ where: { studentId: student.id, page: 51 } })).state).toBe("HEARD");
  });
});

describe("الصلاحيّة (§6 بند 6): المشرف لحفّاظه فقط", () => {
  it("مشرفٌ لا يصل لحافظ غيره: markHeard والتفصيل يُرفضان، واللوحة لا تُظهره", async () => {
    const { student, supUser } = await scaffold();
    const stranger = await createUser(prisma, { roles: [Role.ARIF] }); // مشرفٌ بلا إسناد لهذا الحافظ
    await expect(markHeard({ actorUserId: stranger.id, studentId: student.id, page: 1 }, prisma, NOW)).rejects.toThrow();
    await expect(supervisorHafizDetail(stranger.id, student.id, prisma, NOW)).rejects.toThrow();
    const dash = await supervisorDashboard(stranger.id, prisma, NOW);
    expect(dash.hafiz).toEqual([]);
    const mine = await supervisorDashboard(supUser.id, prisma, NOW);
    expect(mine.hafiz.map((h) => h.studentId)).toEqual([student.id]);
  });

  it("المدير يرى الجميع ويكتب لهم", async () => {
    const { student } = await scaffold();
    const manager = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] });
    const dash = await supervisorDashboard(manager.id, prisma, NOW);
    expect(dash.canManageAll).toBe(true);
    expect(dash.hafiz.map((h) => h.studentId)).toContain(student.id);
    await prisma.muddakirFace.create({ data: { studentId: student.id, page: 5, state: "IN_RIBAT", firstMemorizedOn: dval(weekStart) } });
    expect((await markHeard({ actorUserId: manager.id, studentId: student.id, page: 5 }, prisma, NOW)).heard).toBe(true);
  });
});

describe("تسجيل موضع الخطأ بمصدر SUPERVISOR (§4.4/§6)", () => {
  it("يُنشئ موضعًا بمصدر المشرف، يرفض موضعًا خارج المصحف، وidempotent", async () => {
    const { student, supUser } = await scaffold();
    await prisma.mushafLine.create({ data: { page: 5, lineNo: 3, startSurah: 2, startAyah: 1, endSurah: 2, endAyah: 2 } });
    await recordSupervisorError({ actorUserId: supUser.id, studentId: student.id, page: 5, lineNo: 3 }, prisma, NOW);
    const errs = await prisma.muddakirError.findMany({ where: { studentId: student.id } });
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatchObject({ source: "SUPERVISOR", page: 5, lineNo: 3, recordedById: supUser.id });
    // موضعٌ غير موجودٍ في المصحف ⟵ يُرفض.
    await expect(recordSupervisorError({ actorUserId: supUser.id, studentId: student.id, page: 99, lineNo: 9 }, prisma, NOW)).rejects.toThrow();
    // idempotent: لا يكرّر الموضع المفتوح نفسه.
    await recordSupervisorError({ actorUserId: supUser.id, studentId: student.id, page: 5, lineNo: 3 }, prisma, NOW);
    expect(await prisma.muddakirError.count({ where: { studentId: student.id, resolvedAt: null } })).toBe(1);
  });
});

describe("تأكيد انتظام الأسبوع وإصدار النقاط (§6 بند 3، §7)", () => {
  /** التحق أوّل الأسبوع، وأتمّ هذه الأيّام منه. */
  async function week(...done: number[]) {
    const x = await scaffold();
    await prisma.enrollment.updateMany({ where: { studentId: x.student.id }, data: { startedAt: new Date(at(weekStart)) } });
    const send = (events: DeviceEvent[]) => ingestEvents({ actorUserId: x.student.userId, events }, prisma, NOW);
    if (done.length) await send(done.map((d) => ev(`c${d}`, "DAY_COMPLETE", at(dayPlus(weekStart, d)))));
    return { ...x, send, confirm: () => confirmWeekRegularity({ actorUserId: x.supUser.id, studentId: x.student.id }, prisma, NOW), balance: () => getBalance(x.student.id, prisma) };
  }
  const codes = async (studentId: string) => (await prisma.pointEntry.findMany({ where: { studentId, rule: "WARD", reversedAt: null }, orderBy: { day: "asc" } })).map((r) => r.code);

  it("لا نقاط قبل التأكيد؛ أسبوعٌ كامل = 90، والتأكيد مرّتين لا يكرّر", async () => {
    const x = await week(0, 1, 2, 3, 4, 5, 6);
    expect(await x.balance()).toBe(0);
    await x.confirm();
    expect(await x.balance()).toBe(90);
    await x.confirm();
    expect(await x.balance()).toBe(90);
  });

  it("انقطع يومين ثمّ عاد: يومُ عودته بنصف الدرجة، ولا مداومة", async () => {
    const x = await week(0, 3, 4, 5, 6);
    await x.confirm();
    expect(await codes(x.student.id)).toEqual(["DONE", "MISSED", "MISSED", "HALF", "DONE", "DONE", "DONE"]);
    expect(await x.balance()).toBe(10 - 5 - 5 + 6 + 30);
  });

  it("المعذور لا كسب ولا خصم، والمقضيّ يأخذ درجته", async () => {
    const x = await week(0, 2, 3);
    await x.send([ev("x", "EXCUSE", at(dayPlus(weekStart, 1)), { reason: "ILLNESS" }), ev("m", "MAKEUP_COMPLETE", at(dayPlus(weekStart, 5)), { makeupForDate: dayPlus(weekStart, 4) }), ev("c5", "DAY_COMPLETE", at(dayPlus(weekStart, 5), 30))]);
    await x.confirm();
    expect(await codes(x.student.id)).toEqual(["DONE", "EXCUSED", "DONE", "DONE", "MADE_UP", "DONE"]);
    expect(await x.balance()).toBe(50);
  });

  it("ما لم يُحسم حين التأكيد يُقيَّد حين يُحسم، والرصيد لا ينزل تحت الصفر", async () => {
    const x = await week(0);
    await x.confirm();
    expect(await codes(x.student.id)).toEqual(["DONE", "MISSED", "MISSED", "MISSED", "MISSED"]); // أمسُه ما زال يُقضى
    expect(await x.balance()).toBe(0);
    await x.send([ev("late", "MAKEUP_COMPLETE", at(dayPlus(weekStart, 6)), { makeupForDate: dayPlus(weekStart, 5) })]);
    expect((await codes(x.student.id)).at(-1)).toBe("MADE_UP");
    expect(await x.balance()).toBe(10);
  });

  it("reverseWeekGrants يعكس بقيدٍ مقابل ويفكّ التأكيد، والتأكيد من جديد يعيدها", async () => {
    const x = await week(0, 1, 2, 3, 4, 5, 6);
    await x.confirm();
    const rows = await prisma.pointTransaction.count();
    expect((await reverseWeekGrants({ actorUserId: x.supUser.id, studentId: x.student.id }, prisma, NOW)).reversed).toBe(15);
    expect(await x.balance()).toBe(0);
    expect(await prisma.pointTransaction.count()).toBe(rows * 2);
    expect((await prisma.muddakirWeek.findFirstOrThrow({ where: { studentId: x.student.id } })).regularityConfirmedAt).toBeNull();
    await x.confirm();
    expect(await x.balance()).toBe(90);
  });

  it("ما مضى قبل بدء النظام لا يُحسب", async () => {
    const x = await week(0, 1, 2, 3, 4, 5, 6);
    await prisma.setting.create({ data: { key: "points.startsOn", value: dayPlus(weekStart, 5) } });
    await x.confirm();
    expect(await x.balance()).toBe(20);
  });
});

describe("علاج الأخطاء — الجلسات المتتالية (§4.4)", () => {
  it("جلساتٌ سليمةٌ متتاليةٌ تُغلق الموضع (treatmentCleanSessions=2)", async () => {
    const { student } = await scaffold({ treatmentLineReps: 3, treatmentCleanSessions: 2 });
    const d1 = dayPlus(weekStart, 0), d2 = dayPlus(weekStart, 1), d3 = dayPlus(weekStart, 2);
    const reps = (d: string, n: number) => Array.from({ length: n }, (_, i) => ev(`${d}-t${i}`, "TREATMENT_REP", at(d, i), { page: 10, lineNo: 5 }));
    await ingestEvents({ actorUserId: student.userId, events: [
      ev("eo", "ERROR_OPEN", at(d1), { page: 10, lineNo: 5, source: "RIBAT" }),
      ...reps(d2, 3), ...reps(d3, 3),
    ] }, prisma, NOW);
    const e = await prisma.muddakirError.findFirstOrThrow({ where: { studentId: student.id, page: 10, lineNo: 5 } });
    expect(e.cleanSessions).toBeGreaterThanOrEqual(2);
    expect(e.resolvedAt).not.toBeNull();
  });

  it("خطأٌ جديدٌ في الموضع يصفّر عدّاد الجلسات السليمة", async () => {
    const { student } = await scaffold({ treatmentLineReps: 3, treatmentCleanSessions: 2 });
    const d1 = dayPlus(weekStart, 0), d2 = dayPlus(weekStart, 1), d3 = dayPlus(weekStart, 2), d4 = dayPlus(weekStart, 3);
    const reps = (d: string, n: number) => Array.from({ length: n }, (_, i) => ev(`${d}-t${i}`, "TREATMENT_REP", at(d, i), { page: 10, lineNo: 5 }));
    await ingestEvents({ actorUserId: student.userId, events: [
      ev("eo", "ERROR_OPEN", at(d1), { page: 10, lineNo: 5, source: "RIBAT" }),
      ...reps(d2, 3),                                                   // جلسةٌ سليمةٌ (تتابع ١)
      ev("eo2", "ERROR_OPEN", at(d3), { page: 10, lineNo: 5, source: "RIBAT" }), // خطأٌ جديدٌ يصفّر
      ...reps(d4, 3),                                                   // جلسةٌ سليمةٌ (تتابع ١ من جديد)
    ] }, prisma, NOW);
    const e = await prisma.muddakirError.findFirstOrThrow({ where: { studentId: student.id, page: 10, lineNo: 5 } });
    expect(e.cleanSessions).toBe(1);
    expect(e.resolvedAt).toBeNull(); // لم يبلغ الجلستين المتتاليتين
  });
});

describe("وسم الأوجه الضعيفة (§4.4)", () => {
  it("يُوسم الوجه عند بلوغ أخطائه العتبة إن ضُبطت", async () => {
    const { student } = await scaffold({ weakFaceThreshold: 2 });
    await prisma.muddakirFace.create({ data: { studentId: student.id, page: 100, state: "IN_RIBAT", repErrors: 3 } });
    await prisma.muddakirFace.create({ data: { studentId: student.id, page: 101, state: "IN_RIBAT", repErrors: 1 } });
    await recomputeTreatmentAndWeak(prisma, student.id);
    expect((await prisma.muddakirFace.findFirstOrThrow({ where: { studentId: student.id, page: 100 } })).weak).toBe(true);
    expect((await prisma.muddakirFace.findFirstOrThrow({ where: { studentId: student.id, page: 101 } })).weak).toBe(false);
  });

  it("لا وسمَ إن كانت العتبة null ولو كثرت الأخطاء", async () => {
    const { student } = await scaffold(); // weakFaceThreshold = null
    await prisma.muddakirFace.create({ data: { studentId: student.id, page: 100, state: "IN_RIBAT", repErrors: 9 } });
    await recomputeTreatmentAndWeak(prisma, student.id);
    expect((await prisma.muddakirFace.findFirstOrThrow({ where: { studentId: student.id, page: 100 } })).weak).toBe(false);
  });
});

describe("تغيير المسار ودورة المراجعة (§4.1/§4.3/§6)", () => {
  it("طلب الحافظ يظهر للمشرف، وقبول المدير يضبط pendingTrack + الغد، ويُطبَّق من يومه", async () => {
    const { student, supUser } = await scaffold();
    // الحافظ يطلب المسار ٢ من صفحته (حدثٌ).
    await ingestEvents({ actorUserId: student.userId, events: [ev("req", "TRACK_CHANGE_REQUEST", at(weekStart), { track: 2 })] }, prisma, NOW);
    expect((await latestTrackRequest(prisma, student.id))?.track).toBe(2);
    const detail = await supervisorHafizDetail(supUser.id, student.id, prisma, NOW);
    expect(detail.trackRequest).toEqual({ track: 2, opinion: null });

    const boss = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] });
    await decideTrack({ actorUserId: boss.id, studentId: student.id, track: 2, decision: "APPROVED" }, prisma, NOW);
    const tomorrow = dayPlus("2026-05-13", 1);
    let p = await prisma.muddakirProfile.findUniqueOrThrow({ where: { studentId: student.id } });
    expect(p).toMatchObject({ pendingTrack: 2, effectiveFrom: new Date(`${tomorrow}T00:00:00.000Z`) });
    expect(p.track).toBe(1); // لم يحن موعده بعد

    await applyDueTrackChange(prisma, student.id, "2026-05-13"); // اليوم قبل الموعد ⟵ لا تغيير
    p = await prisma.muddakirProfile.findUniqueOrThrow({ where: { studentId: student.id } });
    expect(p.track).toBe(1);

    await applyDueTrackChange(prisma, student.id, tomorrow); // حلّ الموعد ⟵ يُطبَّق
    p = await prisma.muddakirProfile.findUniqueOrThrow({ where: { studentId: student.id } });
    expect(p).toMatchObject({ track: 2, pendingTrack: null, effectiveFrom: null });
  });

  it("مسارٌ غير مسموحٍ يُرفض", async () => {
    const { student } = await scaffold({ tracks: [1, 2, 3] });
    const boss = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] });
    await expect(changeTrack({ actorUserId: boss.id, studentId: student.id, track: 9 }, prisma, NOW)).rejects.toMatchObject({ key: "trackNotAllowed" });
  });

  it("المشرف يعدّل دورة المراجعة لحافظه", async () => {
    const { student, supUser } = await scaffold();
    await setReviewCycleDays({ actorUserId: supUser.id, studentId: student.id, days: 10 }, prisma);
    expect((await prisma.muddakirProfile.findUniqueOrThrow({ where: { studentId: student.id } })).reviewCycleDays).toBe(10);
    await expect(setReviewCycleDays({ actorUserId: supUser.id, studentId: student.id, days: 0 }, prisma)).rejects.toThrow();
  });
});
