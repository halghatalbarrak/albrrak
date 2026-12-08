import { ProgramKey, StudentState } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { todayTarget } from "../today-target";
import { prisma, resetDb } from "../testing/helpers";
import { createCircle, createStudent, seedMaraqiTrackForStudent, type SeedUnit } from "../testing/factories";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

// ═══════════════ تسكين بسورٍ مجزّأة آيةً بآية (القدر) ═══════════════
//
// maraqiKey(97,1)=1800001، maraqiKey(97,2)=1800002، maraqiKey(96,1)=1900001.
// تسكينٌ على «القدر ١» → frontier=1800001 → وحدتان (الفاتحة+القدر١)
// → التالية القدر آية ٢، لا العلق.
const QADR_VERSE_UNITS: SeedUnit[] = [
  { unitNo: 1, startSurah: 1,  startAyah: 1, endSurah: 1,  endAyah: 7  }, // الفاتحة
  { unitNo: 2, startSurah: 97, startAyah: 1, endSurah: 97, endAyah: 1  }, // القدر آية ١
  { unitNo: 3, startSurah: 97, startAyah: 2, endSurah: 97, endAyah: 2  }, // القدر آية ٢
  { unitNo: 4, startSurah: 97, startAyah: 3, endSurah: 97, endAyah: 3  }, // القدر آية ٣
  { unitNo: 5, startSurah: 97, startAyah: 4, endSurah: 97, endAyah: 4  }, // القدر آية ٤
  { unitNo: 6, startSurah: 97, startAyah: 5, endSurah: 97, endAyah: 5  }, // القدر آية ٥
  { unitNo: 7, startSurah: 96, startAyah: 1, endSurah: 96, endAyah: 19 }, // العلق
];

async function setupQadr() {
  const { student } = await createStudent(prisma);
  await seedMaraqiTrackForStudent(prisma, student.id, { units: QADR_VERSE_UNITS, tarseekhUnits: 1, reviewDaysPerWeek: 5 });
  const prog = await prisma.program.findUniqueOrThrow({ where: { key: ProgramKey.MARAQI }, select: { id: true } });
  const circle = await createCircle(prisma, prog.id);
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: prog.id } });
  await prisma.student.update({ where: { id: student.id }, data: { state: StudentState.IN_MARAQI } });
  return { student };
}

describe("تسكين بسور مجزّأة آية بآية", () => {
  it("تسكين على القدر آية ١ → nextHifz يبدأ من القدر آية ٢", async () => {
    const { student } = await setupQadr();
    await prisma.maraqiPlacement.create({
      data: { studentId: student.id, reachedSurah: 97, reachedAyah: 1 },
    });
    const target = await todayTarget(student.id, new Date("2026-12-08"), prisma);
    expect(target.status).toBe("ACTIVE");
    expect(target.newHifz).toMatchObject({ kind: "NEW", bound: { fromSurah: 97, fromAyah: 2, toSurah: 97, toAyah: 2 } });
  });

  it("تسكين على آخر آية من القدر (آية ٥) → nextHifz يبدأ من العلق آية ١", async () => {
    const { student } = await setupQadr();
    await prisma.maraqiPlacement.create({
      data: { studentId: student.id, reachedSurah: 97, reachedAyah: 5 },
    });
    const target = await todayTarget(student.id, new Date("2026-12-08"), prisma);
    expect(target.status).toBe("ACTIVE");
    expect(target.newHifz).toMatchObject({ kind: "NEW", bound: { fromSurah: 96, fromAyah: 1, toSurah: 96, toAyah: 19 } });
  });
});

// ═══════════════ تسكين مراقي لا يُتجاوزه من جلساتٍ قديمة ═══════════════
//
// إصلاح: frontierBeforeToday يُرشَّح بـnotBefore = يوم التسكين الأخير،
// فالجلسات قبل التسكين لا تُدخَّر في حساب الجبهة.

// ٣ وحداتٍ بسور تعبّر عن ترتيب مراقي الحقيقيّ:
// الوحدة ١: الفاتحة (البداية، index=0)
// الوحدة ٢: القدر ٩٧ (index=18)
// الوحدة ٣: الانشقاق ٨٤ (index=31)
const UNITS: SeedUnit[] = [
  { unitNo: 1, startSurah: 1, startAyah: 1, endSurah: 1, endAyah: 7 },
  { unitNo: 2, startSurah: 97, startAyah: 1, endSurah: 97, endAyah: 5 },
  { unitNo: 3, startSurah: 84, startAyah: 1, endSurah: 84, endAyah: 25 },
];

async function setup() {
  const { student } = await createStudent(prisma);
  await seedMaraqiTrackForStudent(prisma, student.id, { units: UNITS, tarseekhUnits: 1, reviewDaysPerWeek: 5 });
  const prog = await prisma.program.findUniqueOrThrow({ where: { key: ProgramKey.MARAQI }, select: { id: true } });
  const circle = await createCircle(prisma, prog.id);
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: prog.id } });
  await prisma.student.update({ where: { id: student.id }, data: { state: StudentState.IN_MARAQI } });
  return { student, circle };
}

describe("التسكين لا يُتجاوزه من جلسات قبله", () => {
  it("جلسةٌ قديمة (الانشقاق) + تسكين جديد (القدر) → الجبهة عند القدر لا الانشقاق", async () => {
    const { student, circle } = await setup();

    // جلسةٌ قديمة وصلت الانشقاق (index=31 > القدر index=18)
    await prisma.dailySession.create({
      data: {
        studentId: student.id,
        circleId: circle.id,
        date: new Date("2026-01-01"),
        hifzFromSurah: 84, hifzFromAyah: 1,
        hifzToSurah: 84, hifzToAyah: 25,
      },
    });

    // تسكينٌ جديد عند القدر (updatedAt = now، أحدث من الجلسة القديمة)
    await prisma.maraqiPlacement.create({
      data: { studentId: student.id, reachedSurah: 97, reachedAyah: 1 },
    });

    const target = await todayTarget(student.id, new Date("2026-12-08"), prisma);

    expect(target.status).toBe("ACTIVE");
    // بعد الإصلاح: الجبهة عند القدر (وحدتان محسوبتان)، والوحدة التالية هي الانشقاق
    expect(target.newHifz).toMatchObject({ kind: "NEW", bound: { fromSurah: 84, fromAyah: 1, toSurah: 84, toAyah: 25 } });
  });

  it("بلا جلساتٍ بعد التسكين: الجبهة عند التسكين بالضبط", async () => {
    const { student } = await setup();

    await prisma.maraqiPlacement.create({
      data: { studentId: student.id, reachedSurah: 97, reachedAyah: 5 },
    });

    const target = await todayTarget(student.id, new Date("2026-12-08"), prisma);
    expect(target.status).toBe("ACTIVE");
    // وحدتان محفوظتان (الفاتحة + القدر كاملاً)، التالية الانشقاق
    expect(target.newHifz).toMatchObject({ kind: "NEW", bound: { fromSurah: 84 } });
  });
});
