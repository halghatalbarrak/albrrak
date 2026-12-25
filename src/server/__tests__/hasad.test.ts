import { AutoEventType, PointGrantSource, ProgressState, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { maraqiKey } from "@/lib/maraqi-order";
import { recordMurajaah, recordTarseekh } from "../daily-session";
import { createPointItem, getBalance } from "../economy";
import { AuthorizationError, ValidationError } from "../errors";
import { cancelCase, finishAttempt, markAbsent, openAttempt, saveAttempt } from "../hasad-cases";
import { isHeld } from "../hasad-hold";
import { cancelSeason, holdForHasad, listBacklog, listSeasons, openSeason, startEmergency } from "../hasad-open";
import { getHasadOverview } from "../hasad-overview";
import { getHasadSettings, setHasadSettings } from "../hasad-settings";
import { maraqiFrontierKey } from "../maraqi-phase";
import { placeMaraqi } from "../placement-actions";
import { bulkCorrectCirclePositions, correctStudentPosition } from "../position-correction";
import { decideStageTransition } from "../stage-transition";
import { createUser } from "../testing/factories";
import { daysAgo, hasadWorld } from "../testing/hasad";
import { openPastAttendanceDays, prisma, resetDb } from "../testing/helpers";
import { todayTarget } from "../today-target";
import { recordExtra } from "../unified-session";
import { getStudentWeaknessMap } from "../weakness-map";

beforeEach(async () => { await resetDb(); await openPastAttendanceDays(); });
afterAll(() => prisma.$disconnect());

const SUNDAY = "2026-05-10"; // يوم حلقة
type World = Awaited<ReturnType<typeof hasadWorld>>;
/** رصيدٌ ابتدائيّ. */
async function balance(s: World, amount: number) {
  const item = await createPointItem(s.manager.id, { nameAr: "بند", value: 1, grantSource: PointGrantSource.ADMIN });
  await prisma.pointTransaction.create({ data: { studentId: s.student, pointItemId: item.id, amount, grantSource: PointGrantSource.ADMIN, grantedByUserId: s.manager.id } });
}
const pending = () => prisma.approval.findFirstOrThrow({ where: { kind: "STAGE_TRANSITION", status: "PENDING" } });

describe("الاستحقاق", () => {
  it("إتمام الحزب بحفظٍ متقنٍ يستحقّ حصاده ويوقفه؛ والناقص وغير المتقن لا", async () => {
    const s = await hasadWorld();
    await s.hifz(6, 88, 114, 6);
    await s.hifz(5, 87, 87, 19, false);
    expect(await isHeld(s.student, prisma)).toBe(false);
    await s.hifz(4, 87, 87, 19);
    expect(await s.openCaseOf()).toMatchObject({ kind: "HIZB", refId: s.h60.id, hizbIds: [s.h60.id], attempts: 0 });
    expect(await s.state(s.h60.id)).toBe(ProgressState.AWAITING_HASAD);
  });

  it("حزبٌ ومرحلةٌ معاً حصادٌ واحدٌ للمرحلة، وحزبها داخلٌ فيه", async () => {
    const s = await hasadWorld();
    await s.hifz(5, 87, 114, 6);
    await s.harvest((await s.openCaseOf()).id);
    await s.hifz(4, 78, 86, 17);
    expect(await prisma.hasadCase.findMany({ where: { status: "DUE" }, select: { kind: true, refId: true, hizbIds: true } })).toEqual([{ kind: "STAGE", refId: s.main.id, hizbIds: [s.h59.id] }]);
  });

  it("إعادة إرسال الحفظ نفسه لا تُرفض ولا تُكرّر الاستحقاق", async () => {
    const s = await hasadWorld();
    await s.hifz(4, 87, 114, 6);
    await s.hifz(4, 87, 114, 6);
    expect(await prisma.hasadCase.count()).toBe(1);
  });
});

describe("المنع من الخادم في كلّ مسار", () => {
  async function held() {
    const s = await hasadWorld();
    await s.hifz(5, 87, 114, 6);
    return s;
  }
  const no = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ key: "hifzHeldForHasad" });

  it("الجلسة، و«+زيادة»، وتصحيح الموضع مفرداً وجماعيّاً، وتسكين المعلّم", async () => {
    const s = await held();
    await no(s.hifz(4, 86, 86, 17));
    await no(s.hifz(5, 86, 114, 6)); // ولا بتعديل ما سُجّل
    await no(recordExtra({ studentId: s.student, actorId: s.teacher.id, kind: "hifz", date: SUNDAY }, prisma));
    const fix = { fromSurah: 86, fromAyah: 1, toSurah: 86, toAyah: 17, reason: "DATA_ENTRY_ERROR" };
    await no(correctStudentPosition({ studentId: s.student, actorId: s.manager.id, ...fix } as Parameters<typeof correctStudentPosition>[0], prisma));
    const bulk = await bulkCorrectCirclePositions({ circleId: s.circle.id, actorId: s.manager.id, corrections: [{ studentId: s.student, ...fix }], ...fix } as unknown as Parameters<typeof bulkCorrectCirclePositions>[0], prisma);
    expect(bulk).toMatchObject({ corrected: 0, errors: [{ studentId: s.student }] });
    // المعلّم يحدّد الموضع مرّةً قبل أيّ جلسة، فمن بدأ يُرفض تسكينه قبل النظر في إيقافه؛ ومن لم يبدأ بعدُ يمنعه الإيقاف.
    const place = () => placeMaraqi({ actorId: s.teacher.id, studentId: s.student, reachedSurah: 80, reachedAyah: 42 }, prisma);
    await expect(place()).rejects.toMatchObject({ key: "placeChangeProgramAuthorized" });
    expect(await prisma.dailySession.count()).toBe(1);
    await prisma.dailySession.deleteMany(); // كمن لم يبدأ في المنصّة
    await no(place());
  });

  it("المراجعة والترسيخ يستمرّان، ووجهة اليوم تقول إنّه موقوف", async () => {
    const s = await held();
    await recordTarseekh({ studentId: s.student, date: SUNDAY, done: true, actorId: s.teacher.id }, prisma);
    await recordMurajaah({ studentId: s.student, date: SUNDAY, count: 1, actorId: s.teacher.id }, prisma);
    expect((await todayTarget(s.student, daysAgo(0), prisma)).newHifz).toEqual({ kind: "HELD", awaitingApproval: false });
  });

  it("لا مهلة تنتهي وحدها: استحقاقٌ قديمٌ جدّاً ما زال يوقف", async () => {
    const s = await held();
    await prisma.hasadCase.updateMany({ data: { dueAt: new Date("2020-01-01") } });
    await no(s.hifz(0, 86, 86, 17));
  });
});

describe("الجلسة", () => {
  it("المختبِر ليس معلّمه، والتقدّم يُحفظ ويُكمله غيره من حيث انتهى", async () => {
    const s = await hasadWorld();
    await s.hifz(5, 87, 114, 6);
    const c = await s.openCaseOf();
    await expect(openAttempt({ id: s.teacher.id, roles: [Role.TEACHER, Role.RECITER] }, c.id, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    const v = await openAttempt(s.examiner, c.id, prisma);
    expect(v).toMatchObject({ attemptNo: 1, plannedSessions: 1, position: 0 });
    expect(v.steps[0]!.parts[0]).toMatchObject({ surah: 1, from: 1 });
    const findings = { errors: [], hesitations: [{ step: 2 }] };
    await saveAttempt(s.examiner, c.id, { attemptId: v.attemptId, position: 3, findings }, prisma);
    const other = { id: (await createUser(prisma, { roles: [Role.RECITER] })).id, roles: [Role.RECITER] };
    expect(await openAttempt(other, c.id, prisma)).toMatchObject({ attemptId: v.attemptId, attemptNo: 1, position: 3, findings });
    await expect(finishAttempt(other, c.id, { attemptId: v.attemptId, position: 4, findings }, prisma)).rejects.toMatchObject({ key: "hasadNotFinished" });
    await expect(saveAttempt(other, c.id, { attemptId: v.attemptId, position: 999, findings }, prisma)).rejects.toBeInstanceOf(ValidationError);
    await expect(saveAttempt(other, c.id, { attemptId: v.attemptId, position: 1, findings: { errors: [{ step: 0, errorType: "WORD", surah: 50, ayah: 1 }], hesitations: [] } }, prisma)).rejects.toMatchObject({ key: "hasadFaceOutOfRange" });
  });

  it("الغياب لا يُعدّ محاولة", async () => {
    const s = await hasadWorld();
    await s.hifz(5, 87, 114, 6);
    const c = await s.openCaseOf();
    await markAbsent(s.examiner, c.id, prisma);
    await markAbsent(s.examiner, c.id, prisma);
    expect(await s.openCaseOf()).toMatchObject({ attempts: 0, absences: 1 });
    expect((await openAttempt(s.examiner, c.id, prisma)).attemptNo).toBe(1);
  });

  it("المحفوظ قبل المنصّة يدخل في النطاق", async () => {
    const s = await hasadWorld();
    await prisma.maraqiPlacement.create({ data: { studentId: s.student, reachedSurah: 90, reachedAyah: 10, outOfOrder: [{ fromSurah: 67, fromAyah: 1, toSurah: 67, toAyah: 30 }] } });
    const { caseId } = await startEmergency(s.boss, s.student, prisma);
    const parts = (await openAttempt(s.examiner, caseId, prisma)).steps.flatMap((x) => x.parts);
    expect(parts.some((p) => p.surah === 90 && p.to === 10)).toBe(true);
    expect(parts.some((p) => p.surah === 90 && p.to > 10)).toBe(false);
    expect(parts.at(-1)).toMatchObject({ surah: 67, to: 30 });
  });
});

describe("النجاح", () => {
  it("حصاد الحزب يفتح الحفظ تلقائيّاً ويُتمّ الحزب، ويمنح نقاطه مرّةً", async () => {
    const s = await hasadWorld();
    for (const eventType of [AutoEventType.DAILY_HARVEST, AutoEventType.HIZB_EXAM_PASS, AutoEventType.STAGE_EXAM_PASS, AutoEventType.PROMOTION]) await createPointItem(s.manager.id, { nameAr: eventType, value: 7, grantSource: PointGrantSource.AUTO, eventType }); // لا تُضاف فوق نقاط الحصاد
    await s.hifz(5, 87, 114, 6);
    expect(await s.harvest((await s.openCaseOf()).id, 5)).toMatchObject({ rank: "PASS", next: "OPEN", penalty: 0 });
    expect(await isHeld(s.student, prisma)).toBe(false);
    expect(await s.state(s.h60.id)).toBe(ProgressState.COMPLETED);
    expect(await getBalance(s.student, prisma)).toBe(100);
    await s.hifz(4, 86, 86, 17);
  });

  it("حصاد المرحلة لا يفتح إلا باعتماد الإدارة، والرفض يعيده إلى الحصاد", async () => {
    const s = await hasadWorld();
    await s.hifz(6, 87, 114, 6);
    await s.harvest((await s.openCaseOf()).id);
    await s.hifz(5, 78, 86, 17);
    const c = await s.openCaseOf();
    expect(await getBalance(s.student, prisma)).toBe(200); // حزبٌ بتقدير مميّز
    expect(await s.harvest(c.id)).toMatchObject({ next: "AWAITING_APPROVAL" });
    expect(await getBalance(s.student, prisma)).toBe(200); // نقاط المرحلة بعد اعتمادها
    await expect(s.hifz(4, 77, 77, 50)).rejects.toMatchObject({ key: "hifzHeldForHasad" });
    expect((await todayTarget(s.student, daysAgo(0), prisma)).newHifz).toEqual({ kind: "HELD", awaitingApproval: true });

    await decideStageTransition({ approvalId: (await pending()).id, decidedBy: s.manager.id, decision: "REJECTED", note: "يعيد" }, prisma);
    expect(await s.openCaseOf()).toMatchObject({ id: c.id, status: "DUE", attempts: 0 });
    await s.harvest(c.id);
    const { transitioned } = await decideStageTransition({ approvalId: (await pending()).id, decidedBy: s.manager.id, decision: "APPROVED" }, prisma);
    expect(transitioned).toBe(true);
    expect(await getBalance(s.student, prisma)).toBe(700); // المرحلة 500 وحدها، بلا نقاط حزبها معها
    expect(await s.state(s.main.id)).toBe(ProgressState.COMPLETED);
    await s.hifz(4, 77, 77, 50);
  });
});

describe("الرسوب: ثلاث محاولات", () => {
  async function failing(points: number) {
    const s = await hasadWorld();
    await balance(s, points);
    await s.hifz(5, 87, 114, 6);
    return { ...s, caseId: (await s.openCaseOf()).id };
  }

  it("الأولى والثانية بلا خصم ويبقى موقوفاً، والثالثة تخصم 1000 وتعيده من الفاتحة", async () => {
    const s = await failing(2500);
    for (const no of [1, 2]) {
      expect(await s.harvest(s.caseId, 6)).toMatchObject({ rank: "FAIL", attemptNo: no, next: "RETRY", penalty: 0 });
      expect(await isHeld(s.student, prisma)).toBe(true);
      expect(await getBalance(s.student, prisma)).toBe(2500);
    }
    expect(await s.harvest(s.caseId, 6)).toMatchObject({ attemptNo: 3, next: "RESTART", penalty: 1000 });
    expect(await getBalance(s.student, prisma)).toBe(1500);
    expect(await isHeld(s.student, prisma)).toBe(false);
    expect(await s.state(s.h60.id)).toBe(ProgressState.IN_PROGRESS);
    expect(await maraqiFrontierKey(prisma, s.student)).toBeLessThan(maraqiKey(1, 1));
    // سجلّه وخريطة ضعفه باقيان، والرسالتان وصلتا.
    expect(await prisma.dailySession.count({ where: { studentId: s.student } })).toBe(1);
    expect(await prisma.hasad.count({ where: { studentId: s.student, result: "FAIL" } })).toBe(3);
    expect((await getStudentWeaknessMap(s.student, prisma)).totalErrors).toBeGreaterThan(0);
    expect(await prisma.guardianMessage.count({ where: { studentId: s.student, kind: "HASAD_RESTART" } })).toBe(1);
    expect((await getHasadOverview({ id: s.teacher.id, roles: [Role.TEACHER] }, prisma)).letters).toMatchObject([{ studentId: s.student }]);
    // يحفظ من جديد: الفاتحة ثمّ الناس.
    await s.hifz(0, 1, 1, 7);
    expect(await maraqiFrontierKey(prisma, s.student)).toBe(maraqiKey(1, 7));
  });

  it("رصيد 400 يصير 0 ولا سالب، وإعادة الإرسال لا تخصم ثانيةً", async () => {
    const s = await failing(400);
    await s.harvest(s.caseId, 6);
    await s.harvest(s.caseId, 6);
    const v = await openAttempt(s.examiner, s.caseId, prisma);
    const last = { attemptId: v.attemptId, position: 0, findings: { errors: Array.from({ length: 6 }, () => ({ step: 0, errorType: "WORD", surah: 1, ayah: 1 })), hesitations: [] } };
    const first = await finishAttempt(s.examiner, s.caseId, last, prisma); // تُختم قبل آخر وجهٍ لأنّها صارت رسوباً
    expect(first).toMatchObject({ next: "RESTART", penalty: 400 });
    expect(await getBalance(s.student, prisma)).toBe(0);
    await balance(s, 50);
    expect(await finishAttempt(s.examiner, s.caseId, last, prisma)).toEqual(first);
    expect(await getBalance(s.student, prisma)).toBe(50);
  });

  it("إرسالان معاً يُحسبان مرّةً واحدة", async () => {
    const s = await failing(5000);
    const v = await openAttempt(s.examiner, s.caseId, prisma);
    const body = { attemptId: v.attemptId, position: 0, findings: { errors: Array.from({ length: 6 }, () => ({ step: 0, errorType: "WORD", surah: 1, ayah: 1 })), hesitations: [] } };
    await Promise.all([finishAttempt(s.examiner, s.caseId, body, prisma), finishAttempt(s.examiner, s.caseId, body, prisma)]);
    expect(await s.openCaseOf()).toMatchObject({ attempts: 1 });
    expect(await prisma.hasad.count()).toBe(1);
  });

  it("المقدار يضبطه المدير وحده", async () => {
    const s = await failing(2500);
    await expect(setHasadSettings({ id: s.teacher.id, roles: [Role.TEACHER] }, { failPenalty: 0 }, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(setHasadSettings(s.boss, { failPenalty: -5 }, prisma)).rejects.toBeInstanceOf(ValidationError);
    await setHasadSettings(s.boss, { failPenalty: 300 }, prisma);
    expect(await getHasadSettings(prisma)).toEqual({ drawFaces: 5, failPenalty: 300 });
    for (let i = 0; i < 3; i++) await s.harvest(s.caseId, 6);
    expect(await getBalance(s.student, prisma)).toBe(2200);
  });
});

describe("الفصليّ", () => {
  it("تفتحه الإدارة لكلّ الطلاب، ويُتابَع من حُصد ومن بقي، ونجاحه يفتح", async () => {
    const s = await hasadWorld(3);
    await s.hifz(5, 90, 114, 6);
    await s.hifz(5, 90, 114, 6, true, s.ids[1]);
    const input = { name: "الفصل الأول", startsOn: daysAgo(0), endsOn: daysAgo(-14), circleIds: [] };
    await expect(openSeason({ id: s.reciter.id, roles: [Role.RECITER] }, input, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(openSeason(s.boss, { ...input, endsOn: daysAgo(3) }, prisma)).rejects.toMatchObject({ key: "hasadSeasonDates" });
    expect((await openSeason(s.boss, input, prisma)).students).toBe(2); // الثالث بلا محفوظ
    await expect(s.hifz(4, 89, 89, 30)).rejects.toMatchObject({ key: "hifzHeldForHasad" });
    expect(await s.harvest((await s.openCaseOf()).id)).toMatchObject({ next: "OPEN" });
    await s.hifz(4, 89, 89, 30);
    const [season] = await listSeasons(prisma);
    expect(season).toMatchObject({ done: 1 });
    expect(season!.students.map((x) => x.state).sort()).toEqual(["DONE", "LEFT"]);
    expect(await cancelSeason(s.boss, season!.id, prisma)).toEqual({ cancelled: 1 });
    expect(await isHeld(s.ids[1]!, prisma)).toBe(false);
  });

  it("قبل يوم بدئه لا يوقف", async () => {
    const s = await hasadWorld();
    await s.hifz(5, 90, 114, 6);
    await openSeason(s.boss, { name: "قادم", startsOn: daysAgo(-3), endsOn: daysAgo(-9), circleIds: [s.circle.id] }, prisma);
    expect(await isHeld(s.student, prisma)).toBe(false);
    await s.hifz(4, 89, 89, 30);
  });
});

describe("الطارئ", () => {
  it("للمدير ومن وُكّل وحدهما، ويوقف فوراً، ولا يتكرّر المفتوح", async () => {
    const s = await hasadWorld();
    await s.hifz(5, 90, 114, 6);
    await expect(startEmergency(s.examiner, s.student, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    await setHasadSettings(s.boss, { delegates: ["RECITER"] }, prisma);
    const { caseId } = await startEmergency(s.examiner, s.student, prisma);
    expect(await s.openCaseOf()).toMatchObject({ id: caseId, kind: "EMERGENCY" });
    await expect(startEmergency(s.boss, s.student, prisma)).rejects.toMatchObject({ key: "hasadAlreadyDue" });
    await setHasadSettings(s.boss, { delegates: [] }, prisma);
    await expect(startEmergency(s.examiner, s.student, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    for (let i = 0; i < 2; i++) expect(await s.harvest(caseId, 6)).toMatchObject({ next: "RETRY" });
    expect(await s.harvest(caseId, 6)).toMatchObject({ next: "RESTART" }); // العقوبة نفسها
  });

  it("تُلغيه الإدارة ما لم يبدأ", async () => {
    const s = await hasadWorld();
    await s.hifz(5, 90, 114, 6);
    const { caseId } = await startEmergency(s.boss, s.student, prisma);
    await expect(cancelCase(s.examiner, caseId, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    await cancelCase(s.boss, caseId, prisma);
    expect(await isHeld(s.student, prisma)).toBe(false);
    const again = await startEmergency(s.boss, s.student, prisma);
    await openAttempt(s.examiner, again.caseId, prisma);
    await expect(cancelCase(s.boss, again.caseId, prisma)).rejects.toMatchObject({ key: "hasadCaseNotCancellable" });
  });
});

describe("الطلاب الحاليّون", () => {
  it("لا يُوقَف أحدٌ بأثرٍ رجعيّ؛ والإدارة تختار من توقفه", async () => {
    const s = await hasadWorld(2);
    for (const studentId of s.ids) await prisma.maraqiPlacement.create({ data: { studentId, reachedSurah: 86, reachedAyah: 17 } });
    expect(await prisma.hasadCase.count()).toBe(0);
    await s.hifz(5, 85, 85, 22);
    expect(await isHeld(s.student, prisma)).toBe(false); // لم يُتمّ جديداً
    expect((await listBacklog(s.boss, prisma)).map((r) => [r.kind, r.refId])).toEqual([["HIZB", s.h60.id], ["HIZB", s.h60.id]]);
    await expect(listBacklog(s.examiner, prisma)).rejects.toBeInstanceOf(AuthorizationError);
    expect(await holdForHasad(s.boss, [s.student], prisma)).toEqual({ held: 1 });
    expect([await isHeld(s.student, prisma), await isHeld(s.ids[1]!, prisma)]).toEqual([true, false]);
    await s.harvest((await s.openCaseOf()).id);
    expect((await listBacklog(s.boss, prisma)).map((r) => r.id)).toEqual([s.ids[1]]);
  });
});

describe("صفحة الحصاد بحسب الدور", () => {
  it("المختبِر يرى من يجوز له، والمعلّم يرى طالبه ولا يبدؤه، والمعلّم الآخر لا يراه", async () => {
    const s = await hasadWorld();
    await s.hifz(5, 87, 114, 6);
    const row = { studentId: s.student, kind: "HIZB", label: "ح60", attemptNo: 1 };
    expect((await getHasadOverview(s.examiner, prisma)).due).toMatchObject([{ ...row, canStart: true, canCancel: false }]);
    expect((await getHasadOverview({ id: s.teacher.id, roles: [Role.TEACHER] }, prisma)).due).toMatchObject([{ ...row, canStart: false }]);
    expect((await getHasadOverview({ id: (await createUser(prisma, { roles: [Role.TEACHER] })).id, roles: [Role.TEACHER] }, prisma)).due).toEqual([]);
    await s.harvest((await s.openCaseOf()).id, 6);
    const boss = await getHasadOverview(s.boss, prisma);
    expect(boss.due).toMatchObject([{ attemptNo: 2, canCancel: false }]);
    expect(boss.recent).toMatchObject([{ kind: "HIZB", rank: "FAIL", attemptNo: 1 }]);
  });
});
