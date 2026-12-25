import { AttendanceStatus, Role, StudentState } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { isClassDay } from "@/lib/circle-days";
import { addDays, hijriParts } from "@/lib/hijri-month";
import { isLateKhatm, khatmTrend } from "@/lib/hijri-span";
import { buildFollowUp, getActiveStudentsInCircles } from "../dashboard";
import { estimateKhatmDate, estimateKhatmDates } from "../estimate-khatm";
import { prisma, resetDb } from "../testing/helpers";
import { createProgram, createStudent, createUser } from "../testing/factories";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const NOW = new Date("2026-06-01T12:00:00Z");

/** ينشئ ٥ مسارات في برنامج مراقي بوحداتٍ تعطي نهايات السلّم. */
async function scaffoldTracks(programId: string) {
  const mk = async (ord: number, lpd: number, units: [number, number, number, number][]) => {
    const t = await prisma.track.create({
      data: { programId, nameAr: `م${ord}`, linesPerDay: lpd, ordinal: ord, isActive: true },
    });
    let n = 1;
    for (const u of units) {
      await prisma.trackUnit.create({
        data: { trackId: t.id, unitNo: n++, startSurah: u[0], startAyah: u[1], endSurah: u[2], endAyah: u[3] },
      });
    }
    return t;
  };
  // ترتيب حفظ مراقي: ١١٤ نزولاً حتى ٢
  // المسار ١: ٣ أسطر — حتى النبأ (٧٨)
  const t1 = await mk(1, 3, [[114, 1, 78, 1], [78, 2, 78, 40]]);
  // المسار ٢: ٥ أسطر — حتى المجادلة (٥٨)
  const t2 = await mk(2, 5, [[77, 1, 77, 50], [58, 1, 58, 22]]);
  // المسار ٣: نصف وجه — حتى الأحقاف (٤٦)
  const t3 = await mk(3, 7.5, [[57, 1, 57, 29], [46, 1, 46, 35]]);
  // المسار ٤: وجه — حتى العنكبوت (٢٩)
  const t4 = await mk(4, 15, [[45, 1, 45, 37], [29, 1, 29, 69]]);
  // المسار ٥: وجهان — حتى البقرة (٢)
  const t5 = await mk(5, 30, [[28, 1, 28, 88], [2, 1, 2, 286]]);
  return { t1, t2, t3, t4, t5 };
}

/** ينشئ حلقة + طالب + تسجيل. */
async function scaffoldStudent(programId: string) {
  const circle = await prisma.circle.create({
    data: { nameAr: "حلقة", timeSlot: "MAGHRIB", gender: "MALE", programId },
  });
  const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
  const { student } = await createStudent(prisma);
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId } });
  await prisma.student.update({ where: { id: student.id }, data: { state: StudentState.IN_MARAQI } });
  return { student, circle, teacher };
}

type Scaffold = Awaited<ReturnType<typeof scaffoldStudent>>;
/** أيّام حلقةٍ متتالية من يوم. */
function classDays(from: string, count: number): string[] {
  const out: string[] = [];
  for (let d = from; out.length < count; d = addDays(d, 1)) if (isClassDay(d)) out.push(d);
  return out;
}
/** يومٌ حضر فيه وحفظ من موضعٍ إلى موضع، أو غاب (null). */
async function record(s: Scaffold, day: string, hifz: [number, number, number, number] | null, mastered: boolean | null = true) {
  const at = { studentId: s.student.id, circleId: s.circle.id, date: new Date(`${day}T00:00:00Z`) };
  await prisma.attendance.create({ data: { ...at, status: hifz ? AttendanceStatus.PRESENT : AttendanceStatus.ABSENT_UNEXCUSED, recordedBy: s.teacher.id } });
  if (hifz) await prisma.dailySession.create({ data: { ...at, hifzFromSurah: hifz[0], hifzFromAyah: hifz[1], hifzToSurah: hifz[2], hifzToAyah: hifz[3], hifzMastered: mastered } });
}

/** طالبٌ على مسارٍ واحدٍ، كلّ وحدةٍ منه آيةٌ من البقرة. */
async function onAyahTrack(units: number) {
  const program = await createProgram(prisma);
  const track = await prisma.track.create({ data: { programId: program.id, nameAr: "م", linesPerDay: 15, ordinal: 1 } });
  await prisma.trackUnit.createMany({ data: Array.from({ length: units }, (_, i) => ({ trackId: track.id, unitNo: i + 1, startSurah: 2, startAyah: i + 1, endSurah: 2, endAyah: i + 1 })) });
  const s = await scaffoldStudent(program.id);
  await prisma.trackAssignment.create({ data: { studentId: s.student.id, trackId: track.id, reason: "PACE_TEST" } });
  let next = 1;
  /** `perDay`: كم وحدةً أتمّ في كلّ يوم، و٠ غياب. */
  const work = async (from: string, perDay: number[]) => {
    for (const [i, day] of classDays(from, perDay.length).entries()) {
      const n = perDay[i]!;
      await record(s, day, n ? [2, next, 2, next + n - 1] : null);
      next += n;
    }
  };
  return { ...s, id: s.student.id, program, work };
}
const every = (n: number, days: number) => Array<number>(days).fill(n);

describe("الموعد من الحفظ الفعليّ", () => {
  it("بلا مسارٍ أو بلا سجلٍّ كافٍ: السبب بلا تخمين", async () => {
    const program = await createProgram(prisma);
    await scaffoldTracks(program.id);
    const { student } = await scaffoldStudent(program.id);
    expect(await estimateKhatmDate(student.id, NOW, prisma)).toEqual({ kind: "NO_TRACK", donePct: 0 });
    const s = await onAyahTrack(50);
    await s.work("2026-05-10", every(1, 5));
    expect((await estimateKhatmDate(s.id, NOW, prisma)).kind).toBe("INSUFFICIENT_DATA");
  });

  it("الوتيرة ما أتمّه ÷ أيّامه المرصودة: نصف وحدةٍ في اليوم ⟵ ضعف الأيّام", async () => {
    const whole = await onAyahTrack(32), half = await onAyahTrack(22);
    await whole.work("2026-05-10", every(1, 12)); // بقي ٢٠
    await half.work("2026-05-10", [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0]); // بقي ١٦
    expect(await estimateKhatmDate(whole.id, NOW, prisma)).toMatchObject({ kind: "DATE", remainingUnits: 20, date: classDays("2026-06-02", 20).at(-1) });
    expect(await estimateKhatmDate(half.id, NOW, prisma)).toMatchObject({ kind: "DATE", remainingUnits: 16, date: classDays("2026-06-02", 32).at(-1) });
  });

  it("من حضر ولم يحفظ جديداً لا موعد له، وما لم يُتقن لا يُعدّ إنجازاً", async () => {
    const s = await onAyahTrack(50);
    for (const day of classDays("2026-05-10", 12)) await record(s, day, [2, 1, 2, 1], false);
    expect((await estimateKhatmDate(s.id, NOW, prisma)).kind).toBe("NO_PROGRESS");
  });

  it("ما قفزه التسكين موضعٌ لا إنجاز", async () => {
    const s = await onAyahTrack(100);
    await s.work("2026-05-10", every(1, 12));
    await prisma.maraqiPlacement.create({ data: { studentId: s.id, reachedSurah: 2, reachedAyah: 80, outOfOrder: [] } });
    expect((await estimateKhatmDate(s.id, NOW, prisma)).kind).toBe("NO_PROGRESS");
    await record(s, "2026-05-31", [2, 81, 2, 81]);
    expect(await estimateKhatmDate(s.id, NOW, prisma)).toMatchObject({ kind: "DATE", remainingUnits: 19 });
  });

  it("المسار المرفوع: ما بقي من مساره + المسارات الأعلى كاملة", async () => {
    const program = await createProgram(prisma);
    const { t2 } = await scaffoldTracks(program.id);
    const s = await scaffoldStudent(program.id);
    await prisma.trackAssignment.create({ data: { studentId: s.student.id, trackId: t2.id, reason: "PACE_TEST" } });
    for (const day of classDays("2026-05-10", 12)) await record(s, day, [77, 1, 77, 50]);
    expect(await estimateKhatmDate(s.student.id, NOW, prisma)).toMatchObject({ kind: "DATE", remainingUnits: 7 }); // المجادلة + ٣ مساراتٍ × ٢
  });

  it("بلغ نهاية آخر مسارٍ ⟵ أتمّ، والمنجز 100%", async () => {
    const program = await createProgram(prisma);
    const { t5 } = await scaffoldTracks(program.id);
    const s = await scaffoldStudent(program.id);
    await prisma.trackAssignment.create({ data: { studentId: s.student.id, trackId: t5.id, reason: "PACE_TEST" } });
    await record(s, "2026-05-10", [2, 280, 2, 286]);
    expect(await estimateKhatmDate(s.student.id, NOW, prisma)).toEqual({ kind: "COMPLETE", donePct: 100 });
  });
});

describe("التقدّم والتأخّر: آخر 30 يوماً أمام ما قبلها", () => {
  // قبل ٣٠ يوماً من ٠٦-٠١ هو ٠٥-٠٢: عشرون يوم حلقةٍ قبله وعشرون بعده.
  const trendOf = async (recent: number[]) => {
    const s = await onAyahTrack(200);
    await s.work("2026-04-05", every(1, 20));
    await s.work("2026-05-03", recent);
    const k = await estimateKhatmDate(s.id, NOW, prisma);
    if (k.kind !== "DATE") throw new Error(k.kind);
    return { k, trend: khatmTrend(k.date, k.previousDate) };
  };
  it("الموعد السابق من أدائه قبلها، ومن موضعه يومها", async () => {
    const { k, trend } = await trendOf(every(1, 20));
    expect(k.previousDate).toBe(classDays("2026-05-03", 180).at(-1));
    expect(trend.kind).toBe("SAME");
    expect(isLateKhatm(k)).toBe(false);
  });
  it("ضاعف وتيرته ⟵ تحسّن", async () => {
    expect((await trendOf(every(2, 20))).trend.kind).toBe("AHEAD");
  });
  it("نصف وتيرته ⟵ تأخّر أكثر من شهر، فهو في قائمة المتابعة", async () => {
    const { k, trend } = await trendOf([...every(1, 10), ...every(0, 10)]);
    expect(trend.kind).toBe("BEHIND");
    expect(isLateKhatm(k)).toBe(true);
    const [late] = await buildFollowUp(await getActiveStudentsInCircles(null, prisma), NOW, prisma);
    expect(late).toMatchObject({ khatm: k });
    expect(late!.reasons).toContain("KHATM_DELAYED");
  });
  it("سجلّه أقلّ من 30 يوماً ⟵ موعدٌ بلا مقارنة", async () => {
    const s = await onAyahTrack(200);
    await s.work("2026-05-10", every(1, 12));
    const k = await estimateKhatmDate(s.id, NOW, prisma);
    expect(k).toMatchObject({ kind: "DATE", previousDate: null });
    expect(isLateKhatm(k)).toBe(false);
  });
});

describe("تاريخ الختمة بأيّام الحلقة الفعليّة", () => {
  /** طالبٌ يحفظ وحدةً كلّ يوم حلقةٍ بقيت له `left` وحدات، كلٌّ منها يوم حلقة. */
  async function withUnitsLeft(left: number, now: Date) {
    const s = await onAyahTrack(left + 12);
    await s.work(new Date(now.getTime() - 20 * 86_400_000).toISOString().slice(0, 10), every(1, 12));
    return s.id;
  }
  const holiday = (nameAr: string, startsOn: string, endsOn: string) =>
    prisma.annualHoliday.create({ data: { nameAr, startsOn: new Date(startsOn), endsOn: new Date(endsOn), createdBy: "x" } });

  it("ختمةٌ تعبر إجازة: أيّامها لا تُحسب، والمحذوفة لا أثر لها", async () => {
    const id = await withUnitsLeft(5, NOW); // الاثنين 2026-06-01
    expect(await estimateKhatmDate(id, NOW, prisma)).toMatchObject({ kind: "DATE", date: "2026-06-08", remainingUnits: 5, holidaysThrough: null });
    const h = await holiday("إجازة تجريبية", "2026-06-03", "2026-06-13");
    expect(await estimateKhatmDate(id, NOW, prisma)).toMatchObject({ date: "2026-06-17", holidaysThrough: "2026-06-13" });
    await prisma.annualHoliday.update({ where: { id: h.id }, data: { deletedAt: new Date() } });
    expect(await estimateKhatmDate(id, NOW, prisma)).toMatchObject({ date: "2026-06-08", holidaysThrough: null });
  });

  it("إجازاتٌ مضت كلّها ⟵ كأنّها لم تُدخل", async () => {
    const id = await withUnitsLeft(5, NOW);
    await holiday("إجازة ماضية", "2026-01-01", "2026-01-10");
    expect(await estimateKhatmDate(id, NOW, prisma)).toMatchObject({ holidaysThrough: null });
  });

  it("ختمةٌ تعبر سنةً هجريّة: من ذي الحجّة 1447 إلى المحرّم 1448", async () => {
    const now = new Date("2026-06-15T10:00:00Z");
    const id = await withUnitsLeft(5, now);
    const r = await estimateKhatmDate(id, now, prisma);
    if (r.kind !== "DATE") throw new Error(r.kind);
    expect(r.date).toBe("2026-06-22");
    expect([hijriParts("2026-06-15").year, hijriParts(r.date).year]).toEqual([1447, 1448]);
  });

  it("قبيل منتصف الليل بتوقيت مكّة وبعده: اليوم يوم مكّة", async () => {
    const id = await withUnitsLeft(1, NOW);
    expect(await estimateKhatmDate(id, new Date("2026-06-01T20:59:00Z"), prisma)).toMatchObject({ date: "2026-06-02" });
    expect(await estimateKhatmDate(id, new Date("2026-06-01T21:01:00Z"), prisma)).toMatchObject({ date: "2026-06-03" });
  });

  it("وحدات المسار الأعلى لا تُعَدّ إلا بعد نهاية الذي قبله، والتسكين موضعٌ معتبر", async () => {
    const program = await createProgram(prisma);
    const mk = async (ordinal: number, units: number[][]) => {
      const t = await prisma.track.create({ data: { programId: program.id, nameAr: `م${ordinal}`, linesPerDay: ordinal, ordinal } });
      await prisma.trackUnit.createMany({ data: units.map(([a, b, x, y], i) => ({ trackId: t.id, unitNo: i + 1, startSurah: a, startAyah: b, endSurah: x, endAyah: y })) });
      return t;
    };
    const t1 = await mk(1, [[114, 1, 100, 11], [99, 1, 78, 40]]);
    await mk(2, [[114, 1, 78, 40], [77, 1, 58, 22]]); // يبدأ من أوّل الحفظ كمسارات المنصّة
    const s = await scaffoldStudent(program.id);
    await prisma.trackAssignment.create({ data: { studentId: s.student.id, trackId: t1.id, reason: "PACE_TEST" } });
    const days = classDays("2026-05-10", 13);
    for (const day of days.slice(0, 12)) await record(s, day, [114, 1, 114, 6]);
    expect(await estimateKhatmDate(s.student.id, NOW, prisma)).toMatchObject({ remainingUnits: 2 });
    await prisma.maraqiPlacement.create({ data: { studentId: s.student.id, reachedSurah: 100, reachedAyah: 11, outOfOrder: [] } });
    await record(s, days[12]!, [99, 1, 99, 8]);
    expect(await estimateKhatmDate(s.student.id, NOW, prisma)).toMatchObject({ remainingUnits: 1 });
  });

  it("الحساب نفسه في الإحصاءات والرئيسيّة", async () => {
    const id = await withUnitsLeft(5, new Date());
    const one = await estimateKhatmDate(id, new Date(), prisma);
    expect(one.kind).toBe("DATE");
    expect((await estimateKhatmDates([id], new Date(), prisma)).get(id)).toEqual(one);
  });
});
