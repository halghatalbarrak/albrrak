import { randomUUID } from "node:crypto";
import { AttendanceStatus, CertificateTemplate, HasadResult, HasadType, type MuddakirStaffRole, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET, POST } from "@/app/api/reports/route";
import { hijriMonthDays } from "@/lib/hijri-month";
import type { DayReport, MonthReport, ReportsList, ReportView } from "@/lib/program-reports";
import { assignToListener } from "../muddakir-listeners";
import { ensureMuddakirProfile } from "../muddakir-profile";
import { listReports, publishReport, readReport, setGoals } from "../program-reports";
import { closeQuranDay, openQuranDay, recordQuranDay } from "../quran-day";
import { mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser, seedHizbBoundaries, seedMaraqiTrackForStudent, seedMushafFaces } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

let programId: string, seq = 0;
beforeEach(async () => {
  await resetDb();
  await Promise.all([seedMushafFaces(prisma), seedHizbBoundaries(prisma)]);
  programId = (await createProgram(prisma, ProgramKey.MUDDAKIR)).id;
});
afterAll(() => prisma.$disconnect());

async function person(roles: Role[] = [], staff?: MuddakirStaffRole) {
  const authId = `reports-${++seq}`, user = await createUser(prisma, { roles, authId });
  if (staff) await prisma.muddakirStaff.create({ data: { userId: user.id, role: staff, assignedBy: user.id } });
  return { id: user.id, roles, headers: { authorization: `Bearer ${await mintJwt(authId)}`, "content-type": "application/json" } };
}
type Person = Awaited<ReturnType<typeof person>>;
const get = (p: { headers: HeadersInit }, q = "") => GET(new Request(`http://t/api/reports${q}`, { headers: p.headers }));
const post = (p: { headers: HeadersInit }, body: object) => POST(new Request("http://t/api/reports", { method: "POST", headers: p.headers, body: JSON.stringify(body) }));
const json = async <T>(r: Response) => (await r.json()) as T;

async function hafiz() {
  const { user, student } = await createStudent(prisma);
  await ensureMuddakirProfile(prisma, student.id);
  await prisma.enrollment.create({ data: { studentId: student.id, programId, startedAt: new Date() } });
  await prisma.muddakirFace.createMany({ data: Array.from({ length: 21 }, (_, i) => ({ studentId: student.id, page: i + 1, state: "IN_REVIEW" as const })) });
  return { userId: user.id, id: student.id, name: user.nameAsInId };
}
async function team(count: number) {
  const boss = await person([Role.SUPER_ADMIN]), l = await person();
  await prisma.muddakirListener.create({ data: { userId: l.id, inviteId: "i" } });
  const list = [];
  for (let i = 0; i < count; i++) list.push(await hafiz());
  await assignToListener(boss.id, l.id, list.map((h) => h.id));
  return { boss, l, list };
}
/** يومٌ قرآنيّ: لكلّ حافظٍ أخطاؤه في جزئه الأوّل، وnull لمن غاب. */
async function quranDay(t: Awaited<ReturnType<typeof team>>, errors: (number | null)[]) {
  const dayId = await openQuranDay(t.boss.id);
  const press = (studentId: string, hizb: number, type: string) => ({ clientEventId: randomUUID(), type, occurredAt: new Date(Date.now() - 1000).toISOString(), payload: { dayId, studentId, hizb } });
  await recordQuranDay(t.l.id, errors.flatMap((n, i) => (n === null ? [] : [...Array.from({ length: n }, () => press(t.list[i]!.id, 1, "ERROR")), press(t.list[i]!.id, 1, "DONE"), press(t.list[i]!.id, 2, "DONE")])));
  await closeQuranDay(t.boss.id, t.list.filter((_, i) => errors[i] === null).map((h) => h.id));
  return dayId;
}
const dayOf = async (p: Person, id: string) => (await readReport(p, "day", id)).report as DayReport;

describe("تقرير اليوم القرآنيّ", () => {
  it("جاهزٌ فور الإغلاق: الأجزاء والحضور والإتقان والأخطاء والمسمّعون والأوجه", async () => {
    const t = await team(5), id = await quranDay(t, [2, 3, 11, 0, null]);
    expect(await dayOf(t.boss, id)).toMatchObject({
      juz: 4, faces: 80, change: null, listeners: 1, errorsPerJuz: 4,
      attendance: { attended: 4, apologised: 0, absent: 1 }, mastery: { excellent: 2, pass: 1, fail: 1, short: 0 },
    });
    expect((await listReports(t.boss)).days).toMatchObject([{ id, published: false }]);
  });

  it("يومٌ لم يُقيَّد في كشف النقاط يُحسب بالقاعدة نفسها فيعطي الأرقام نفسها", async () => {
    const t = await team(4), id = await quranDay(t, [2, 3, 11, 0]), before = await dayOf(t.boss, id);
    await prisma.pointEntry.deleteMany();
    expect(await dayOf(t.boss, id)).toEqual(before);
  });

  it("المقارنة بآخر يومٍ أصليّ، والمفتوح لا تقرير له", async () => {
    const t = await team(4), first = await quranDay(t, [0, null, null, null]);
    await prisma.quranDay.update({ where: { id: first }, data: { openedAt: new Date(Date.now() - 7 * 86_400_000) } });
    await prisma.quranDaySuspension.deleteMany();
    const second = await quranDay(t, [0, 0, 0, null]);
    expect((await dayOf(t.boss, second)).change).toBe(2);
    await prisma.quranDay.update({ where: { id: second }, data: { closedAt: null } });
    await expect(readReport(t.boss, "day", second)).rejects.toMatchObject({ key: "reportNotFound" });
  });

  it("أقلّ من ثلاثة: لا تقييم ولا أخطاء، فقد تدلّ على صاحبها. ولم يحضر أحد: أصفارٌ بلا خطأ", async () => {
    const t = await team(3);
    expect(await dayOf(t.boss, await quranDay(t, [0, 5, null]))).toMatchObject({ juz: 2, mastery: null, errorsPerJuz: null, attendance: { attended: 2, absent: 1 } });
    await prisma.quranDay.updateMany({ data: { openedAt: new Date(Date.now() - 7 * 86_400_000) } });
    await prisma.quranDaySuspension.deleteMany();
    expect(await dayOf(t.boss, await quranDay(t, [null, null, null]))).toMatchObject({ juz: 0, change: -2, listeners: 0, faces: 0, mastery: null, attendance: { attended: 0, absent: 3 } });
  });
});

describe("التقرير الشهريّ", () => {
  // المحرّم 1447 وما قبله، و«اليوم» في صفر.
  const days = hijriMonthDays("2025-07-10"), before = hijriMonthDays("2025-06-10"), after = hijriMonthDays("2025-08-05");
  const NOW = new Date("2025-08-05T09:00:00Z"), ID = "1447-01";
  const at = (iso: string) => new Date(`${iso}T09:00:00Z`), date = (iso: string) => new Date(`${iso}T00:00:00Z`);
  const workday = (list: string[], n = 0) => list.filter((d) => ![5, 6].includes(date(d).getUTCDay()))[n]!;
  const friday = days.find((d) => date(d).getUTCDay() === 5)!;
  const month = async (p: Person, id = ID, now = NOW) => (await readReport(p, "month", id, prisma, now)).report as MonthReport;
  const learn = (studentId: string, day: string, [fromS, fromA, toS, toA]: number[], hifzMastered = true) =>
    prisma.dailySession.create({ data: { studentId, circleId: "c", date: date(day), hifzMastered, hifzFromSurah: fromS, hifzFromAyah: fromA, hifzToSurah: toS, hifzToAyah: toA } });
  async function student(startedAt: string, program?: string) {
    const { student: s } = await createStudent(prisma);
    await prisma.enrollment.create({ data: { studentId: s.id, programId: program ?? (await prisma.program.upsert({ where: { key: "MARAQI" }, create: { key: "MARAQI", nameAr: "مراقي" }, update: {} })).id, startedAt: at(startedAt) } });
    return s.id;
  }

  it("الأوجه الجديدة: المتقن لأوّل مرّة في يوم حلقة، بأيّ ترتيب، ومعه أوجه مُدَّكِر", async () => {
    const boss = await person([Role.SUPER_ADMIN]);
    const [a, b, gone] = [await student(before[0]!), await student(days[2]!), await student(before[0]!)], h = await student(before[0]!, programId);
    await learn(a, workday(before), [2, 1, 2, 16]); // وجهان في الشهر السابق
    await learn(a, workday(days), [1, 1, 1, 7]); // وجه
    await learn(a, workday(days, 1), [1, 1, 1, 7]); // أُعيد: لا يُعدّ
    await learn(a, workday(days, 2), [2, 17, 2, 24], false); // لم يُتقن
    await learn(b, workday(days), [114, 1, 112, 4]); // بترتيب الحفظ: آخر وجه
    await learn(b, friday, [111, 1, 111, 5]); // جمعة
    await learn(gone, workday(days), [1, 1, 1, 7]);
    await prisma.student.update({ where: { id: gone }, data: { deletedAt: NOW } });
    await prisma.muddakirFace.createMany({ data: [{ studentId: h, page: 50, state: "IN_REVIEW", firstMemorizedOn: date(friday) }, { studentId: h, page: 51, state: "IN_REVIEW" }] });
    const r = await month(boss);
    expect(r).toMatchObject({ date: days[0], until: null, newFaces: 3, change: 50, beneficiaries: 3 });
    expect(r.trend.map((x) => x.faces)).toEqual([2, 3]);
    expect(await month(boss, "1446-12")).toMatchObject({ newFaces: 2, change: null, trend: [{ faces: 2 }] }); // أوّل شهر
    expect(await month(boss, "1447-02")).toMatchObject({ until: "2025-08-05", newFaces: null, change: null });
  });

  it("المراجعة والحضور والشهادات والجوائز والاختبارات", async () => {
    const boss = await person([Role.SUPER_ADMIN]), a = await student(days[0]!), b = await student(days[0]!);
    await seedMaraqiTrackForStudent(prisma, a, { units: [], linesPerDay: 7.5 });
    await prisma.dailySession.create({ data: { studentId: a, circleId: "c", date: date(workday(days)), murajaahDone: true, murajaahCount: 6 } });
    const status = [AttendanceStatus.PRESENT, AttendanceStatus.LATE, AttendanceStatus.PRESENT, AttendanceStatus.ABSENT_UNEXCUSED];
    await prisma.attendance.createMany({ data: [...status.map((s, i) => ({ studentId: a, circleId: "c", date: date(workday(days, i)), status: s, recordedBy: "x" })), { studentId: b, circleId: "c", date: date(friday), status: AttendanceStatus.ABSENT_UNEXCUSED, recordedBy: "x" }] });
    const cert = (template: CertificateTemplate, extra = {}) => prisma.certificate.create({ data: { studentId: a, template, issuedAt: at(days[3]!), verifyToken: randomUUID(), ...extra } });
    await cert(CertificateTemplate.KHATM); await cert(CertificateTemplate.MUDDAKIR_KHATM); await cert(CertificateTemplate.MAIN_STAGE);
    await cert(CertificateTemplate.KHATM, { revokedAt: NOW }); await cert(CertificateTemplate.MAIN_STAGE, { issuedAt: at(before[3]!) });
    const buy = { studentId: a, marketItemId: "m", pricePaid: 5, sellerUserId: "x" };
    await prisma.purchase.createMany({ data: [{ ...buy, deliveredAt: at(days[4]!) }, buy] });
    const exam = (result: HasadResult, kind: HasadType = HasadType.HIZB) => prisma.hasad.create({ data: { studentId: a, stageId: "s", reciterId: "x", fromSurah: 1, fromAyah: 1, toSurah: 1, toAyah: 7, conductedAt: at(days[5]!), result, kind } });
    await exam(HasadResult.EXCELLENT); await exam(HasadResult.PASS);
    expect((await month(boss)).exams).toBeNull(); // أقلّ من ثلاثة
    await exam(HasadResult.FAIL);
    expect(await month(boss)).toMatchObject({ reviewFaces: 3, attendance: 75, khatm: 1, stages: 1, gifts: 1, juz: null, exams: { excellent: 1, pass: 1, fail: 1 }, goals: null }); // الختمة لصاحبها مرّة
  });

  /** ينقل يوماً قرآنيّاً إلى الشهر. */
  const move = (id: string, day: string) => prisma.quranDay.update({ where: { id }, data: { openedAt: at(day), closedAt: at(day) } });

  it("مراجعة مُدَّكِر مع مراجعة الحلقات: شريحة اليوم لمن أتمّها، وورد التثبيت بأجزائه", async () => {
    const boss = await person([Role.SUPER_ADMIN]), a = await student(days[0]!), h = await student(days[0]!, programId), k = await student(days[0]!, programId);
    await seedMaraqiTrackForStudent(prisma, a, { units: [], linesPerDay: 7.5 });
    await prisma.dailySession.create({ data: { studentId: a, circleId: "c", date: date(workday(days)), murajaahDone: true, murajaahCount: 6 } }); // 3 أوجه
    await ensureMuddakirProfile(prisma, h);
    await prisma.muddakirProfile.update({ where: { studentId: h }, data: { reviewCycleDays: 7 } });
    await prisma.muddakirFace.createMany({ data: Array.from({ length: 21 }, (_, i) => ({ studentId: h, page: i + 1, state: "IN_REVIEW" as const, reviewEnteredOn: i < 14 ? null : date(days[10]!) })) });
    const rows: [string, boolean][] = [[days[4]!, true], [days[5]!, false], [days[6]!, true], [days[15]!, true]]; // ومنها الجمعة
    await prisma.muddakirDay.createMany({ data: rows.map(([d, reviewDone]) => ({ studentId: h, dayDate: date(d), reviewDone })) });
    const slices = 2 + 2 + 3; // 14 وجهاً على 7 أيّام، ثمّ 21
    expect((await month(boss)).reviewFaces).toBe(3 + slices);
    // من ختم: وردان في الشهر، وورد في الشهر السابق لا يُعدّ
    await ensureMuddakirProfile(prisma, k);
    await prisma.muddakirProfile.update({ where: { studentId: k }, data: { phase: "TATHBIT" } });
    await prisma.muddakirTathbitDegree.upsert({ where: { degreeNo: 1 }, create: { degreeNo: 1, dailyJuz: 1, khatmaDays: 30, khatmaCount: 3 }, update: { dailyJuz: 1, khatmaCount: 3, active: true } });
    await prisma.muddakirRecitation.create({ data: { studentId: k, kind: "FINAL", stage: 6, passed: true, examinerId: "x", recitedOn: date(before[20]!) } });
    await prisma.muddakirEvent.createMany({ data: [before[25]!, days[1]!, days[2]!].map((d) => ({ clientEventId: randomUUID(), studentId: k, dayDate: date(d), type: "WARD_COMPLETE", occurredAt: at(d) })) });
    expect((await month(boss)).reviewFaces).toBe(3 + slices + 40);
  });

  it("الحضور: الحلقات والأيّام القرآنيّة معاً، والمعذور لا له ولا عليه، ومن سُجّل مرّتين في يومٍ يُعدّ مرّة", async () => {
    const boss = await person([Role.SUPER_ADMIN]), day = workday(days, 3);
    const [a, b, c, d] = [await student(days[0]!), await student(days[0]!, programId), await student(days[0]!, programId), await student(days[0]!, programId)];
    const mark = (studentId: string, on: string, status: AttendanceStatus) => prisma.attendance.create({ data: { studentId, circleId: "c", date: date(on), status, recordedBy: "x" } });
    await mark(a, workday(days), AttendanceStatus.PRESENT); await mark(a, workday(days, 1), AttendanceStatus.ABSENT_UNEXCUSED);
    await mark(a, workday(days, 2), AttendanceStatus.ABSENT_EXCUSED); await mark(a, day, AttendanceStatus.PRE_EXCUSED);
    expect((await month(boss)).attendance).toBe(50);
    const { id: dayId } = await prisma.quranDay.create({ data: { openedBy: "x", openedAt: at(day), closedAt: at(day) } });
    await prisma.quranDayAttendance.create({ data: { dayId, studentId: b, status: "PRESENT", markedBy: "x" } });
    await prisma.quranDaySuspension.create({ data: { dayId, studentId: c, suspendedBy: "x" } });
    await prisma.quranDayApology.create({ data: { dayId, studentId: d, reason: "عذر", submittedBy: "x", status: "ACCEPTED" } });
    await mark(b, day, AttendanceStatus.ABSENT_UNEXCUSED); // حضر اليوم القرآنيّ نفسه
    expect((await month(boss)).attendance).toBe(50); // 2 من 4
    await prisma.quranDaySuspension.deleteMany();
    expect((await month(boss)).attendance).toBe(67); // 2 من 3
  });

  it("نتائج الاختبارات والأجزاء والأهداف: حصاد الأحزاب مع الأيّام القرآنيّة", async () => {
    const t = await team(5), id = await quranDay(t, [2, 3, 11, 0, null]), a = await student(days[0]!);
    await move(id, days[8]!);
    await prisma.hasad.create({ data: { studentId: a, stageId: "s", reciterId: "x", fromSurah: 1, fromAyah: 1, toSurah: 1, toAyah: 7, conductedAt: at(days[5]!), result: HasadResult.PASS, kind: HasadType.HIZB } });
    const r = await month(t.boss);
    expect(r).toMatchObject({ juz: 4, exams: { excellent: 2, pass: 2, fail: 1 }, attendance: 80 });
    expect(r).not.toHaveProperty("muddakir");
    await setGoals(t.boss, ID, { exams: 9 }, prisma, NOW);
    await move(id, after[1]!);
    await learn(a, workday(days), [1, 1, 1, 7]); // يبقى للشهر بيانٌ بعد نقل يومه القرآنيّ
    expect((await month(t.boss)).goals!.rows).toEqual([{ key: "exams", done: 4, target: 9 }]);
  });

  it("لا يُعدّ شخصٌ ولا وجهٌ مرّتين بين البرامج، والمراحل من البرامج كلّها", async () => {
    const boss = await person([Role.SUPER_ADMIN]), a = await student(before[0]!);
    await prisma.enrollment.updateMany({ where: { studentId: a }, data: { endedAt: at(days[3]!) } }); // انتقل في الشهر نفسه
    await prisma.enrollment.create({ data: { studentId: a, programId, startedAt: at(days[3]!) } });
    await learn(a, workday(days), [1, 1, 1, 7]); // الوجه الأوّل في مراقي
    await prisma.muddakirFace.createMany({ data: [1, 2].map((page) => ({ studentId: a, page, state: "IN_REVIEW" as const, firstMemorizedOn: date(days[20]!) })) });
    for (const template of [CertificateTemplate.QAIDAH, CertificateTemplate.MUDDAKIR_TATHBIT, CertificateTemplate.MUDDAKIR_STAGE, CertificateTemplate.SUB_STAGE]) await prisma.certificate.create({ data: { studentId: a, template, issuedAt: at(days[3]!), verifyToken: randomUUID() } });
    expect(await month(boss)).toMatchObject({ beneficiaries: 1, newFaces: 2, stages: 3 });
  });

  it("المنشور لا يتغيّر بتغيّر الحساب حتّى يُعاد نشره", async () => {
    const boss = await person([Role.SUPER_ADMIN]), reader = await person([Role.TEACHER]);
    await learn(await student(days[0]!), workday(days), [1, 1, 1, 7]);
    // تقريرٌ نُشر قبل جمع البرامج
    const old = { kind: "month", id: ID, date: days[0], until: null, newFaces: 9, change: null, beneficiaries: 5, reviewFaces: null, attendance: null, trend: [], khatm: 0, stages: 0, gifts: 0, exams: null, muddakir: { huffaz: 4, days: 1, juz: 7, errorsPerJuz: 2 }, goals: null };
    await prisma.setting.create({ data: { key: `report.published:month:${ID}`, value: old } });
    expect((await readReport(reader, "month", ID, prisma, NOW)).report).toEqual(old);
    expect(await readReport(boss, "month", ID, prisma, NOW)).toMatchObject({ published: true, changed: true, report: { newFaces: 1 } });
    await publishReport(boss, "month", ID, true, prisma, NOW);
    expect((await readReport(reader, "month", ID, prisma, NOW)).report).toMatchObject({ newFaces: 1 });
  });

  it("أهداف الشهر التالي: ما أُدخل وحده، بتقدّمه الفعليّ", async () => {
    const boss = await person([Role.SUPER_ADMIN]), a = await student(days[0]!);
    await learn(a, workday(days), [1, 1, 1, 7]);
    await learn(a, workday(after), [2, 1, 2, 5]);
    await student(after[1]!);
    await setGoals(boss, ID, { faces: 10, students: 4, exams: 0 }, prisma, NOW);
    expect((await month(boss)).goals).toEqual({ date: after[0], until: "2025-08-05", rows: [{ key: "faces", done: 1, target: 10 }, { key: "students", done: 1, target: 4 }] });
    for (const bad of [{ faces: -1 }, { faces: 1.5 }, { faces: "9" }]) await expect(setGoals(boss, ID, bad, prisma, NOW)).rejects.toMatchObject({ key: "fieldRequiredOrInvalid" });
    await setGoals(boss, ID, {}, prisma, NOW);
    expect((await month(boss)).goals).toBeNull();
    expect(await prisma.setting.count({ where: { key: "report.goals" } })).toBe(1);
  });

  it("الشهر الجاري لا يُنشر قبل انتهائه، وبلا بياناتٍ لا أشهر", async () => {
    const boss = await person([Role.SUPER_ADMIN]);
    expect((await listReports(boss, prisma, NOW)).months).toEqual([]);
    await learn(await student(days[0]!), workday(days), [1, 1, 1, 7]);
    expect((await listReports(boss, prisma, NOW)).months.map((m) => [m.id, m.complete])).toEqual([["1447-02", false], [ID, true]]);
    await expect(publishReport(boss, "month", "1447-02", true, prisma, NOW)).rejects.toMatchObject({ key: "reportMonthOpen" });
    await publishReport(boss, "month", ID, true, prisma, NOW);
    expect((await listReports(await person([Role.TEACHER]), prisma, NOW)).months).toEqual([{ id: ID, date: days[0], complete: true, published: true }]);
  });
});

describe("النشر والصلاحيات", () => {
  it("قبل النشر للإدارة وحدها، وبعده للقرّاء بالأرقام التي نُشرت، ثمّ يُلغى", async () => {
    const t = await team(4), id = await quranDay(t, [0, 0, 0, null]), q = `?kind=day&id=${id}`;
    const readers = [await person([Role.GUARDIAN]), await person([Role.STUDENT]), await person([Role.TEACHER])];
    for (const r of readers) {
      expect(await json<ReportsList>(await get(r))).toEqual({ manage: { day: false, month: false }, days: [], months: [] });
      expect((await get(r, q)).status).toBe(400);
      expect((await post(r, { kind: "day", id, publish: true })).status).toBe(403);
      expect((await post(r, { id: "1447-01", goals: { faces: 1 } })).status).toBe(403);
    }
    expect((await post(t.boss, { kind: "day", id, publish: true })).status).toBe(200);
    // لا اسم ولا معرّف شخصٍ فيما يصل القارئ
    const text = await (await get(readers[0]!, q)).text();
    for (const h of t.list) for (const x of [h.id, h.userId, h.name]) expect(text).not.toContain(x);
    expect(text).not.toContain(t.l.id);
    // تغيّرت الأرقام: القارئ على المنشور، والمدير يُنبَّه
    await prisma.pointEntry.deleteMany();
    await prisma.quranDayEvent.deleteMany({ where: { studentId: t.list[0]!.id } });
    expect((await json<ReportView>(await get(readers[0]!, q))).report).toMatchObject({ juz: 3 });
    expect(await json<ReportView>(await get(t.boss, q))).toMatchObject({ published: true, changed: true, report: { juz: 2 } });
    await post(t.boss, { kind: "day", id, publish: true });
    expect(await json<ReportView>(await get(t.boss, q))).toMatchObject({ changed: false });
    expect(await prisma.setting.count({ where: { key: { startsWith: "report." } } })).toBe(1);
    await post(t.boss, { kind: "day", id, publish: false });
    expect((await get(readers[0]!, q)).status).toBe(400);
  });

  it("حدود المستويات من إعدادات النقاط، والمنشور يبقى بحدوده، وما نُشر بلا حدود لا يُعدّ متغيّراً", async () => {
    const t = await team(3), id = await quranDay(t, [0, 0, 0]), q = `?kind=day&id=${id}`, reader = await person([Role.GUARDIAN]);
    expect(await json<ReportView>(await get(t.boss, q))).toMatchObject({ limits: { excellent: 2, pass: 10 } });
    await post(t.boss, { kind: "day", id, publish: true });
    const row = await prisma.setting.findFirstOrThrow({ where: { key: `report.published:day:${id}` } });
    const old = { ...(row.value as object), limits: undefined };
    await prisma.setting.create({ data: { key: "points.values", value: { excellentPerJuz: 3, passPerJuz: 8 } } });
    expect(await json<ReportView>(await get(t.boss, q))).toMatchObject({ limits: { excellent: 3, pass: 8 }, changed: true });
    expect(await json<ReportView>(await get(reader, q))).toMatchObject({ limits: { excellent: 2, pass: 10 } });
    await prisma.setting.update({ where: { id: row.id }, data: { value: JSON.parse(JSON.stringify(old)) } });
    expect(await json<ReportView>(await get(reader, q))).toMatchObject({ limits: { excellent: 3, pass: 8 } });
    expect(await json<ReportView>(await get(t.boss, q))).toMatchObject({ changed: false });
  });

  it("مدير مُدَّكِر ينشر اليوم القرآنيّ دون الشهريّ، ومن لا صفة له لا يرى شيئاً", async () => {
    const t = await team(1), id = await quranDay(t, [0]), manager = await person([], "MANAGER");
    expect((await post(manager, { kind: "day", id, publish: true })).status).toBe(200);
    expect((await post(manager, { kind: "month", id: "1447-01", publish: true })).status).toBe(403);
    expect((await json<ReportsList>(await get(manager))).manage).toEqual({ day: true, month: false });
    for (const p of [await person(), await person([Role.DONOR]), await person([], "SUPERVISOR")]) expect((await get(p)).status).toBe(403);
    expect((await GET(new Request("http://t/api/reports"))).status).toBe(401);
  });
});
