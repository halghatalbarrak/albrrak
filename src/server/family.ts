import { type PrismaClient } from "@prisma/client";

import { programName } from "@/i18n/ar/gamification";
import { addDays } from "@/lib/hijri-month";
import { makkahDayDate } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import { classCalendar } from "./class-days";
import { earners, rankCircle, rankProgram, type RankRow } from "./display/ranking";
import { getBalance } from "./economy";
import { muddakirProgramId } from "./muddakir-profile";
import { attendanceMarks, learnedFaces, monthOf } from "./program-reports";

// أبناء وليّ الأمر جنباً إلى جنب: صفحته وشاشة البيت من مصدرٍ واحد، فلا يختلف ترتيبٌ ولا نقاط بينهما.

const ATTENDANCE_DAYS = 30; // كسجلّ الابن في صفحة وليّه

/** أبناء هذا الوليّ المرتبطون به وحدهم، بترتيبٍ ثابت. */
export async function childrenOf(guardianId: string, db: PrismaClient = prisma): Promise<{ studentId: string; name: string }[]> {
  const links = await db.guardianLink.findMany({ where: { guardianId, status: { not: "UNLINKED" }, student: { deletedAt: null } }, select: { studentId: true, student: { select: { user: { select: { nameAsInId: true } } } } } });
  return [...new Map(links.map((l) => [l.studentId, { studentId: l.studentId, name: l.student.user.nameAsInId }])).values()].sort((a, b) => a.name.localeCompare(b.name, "ar") || a.studentId.localeCompare(b.studentId));
}

/** ترتيب كلّ حلقةٍ أو برنامجٍ يُقرأ مرّةً وإن كان فيه أخوان. */
export type Ranks = Map<string, Promise<RankRow[]>>;
export interface Standing { /** حلقته، أو برنامجه إن كان بلا حلقة */ place: string; rows: RankRow[]; /** ترتيبه الحقيقيّ، وبلا نقاطٍ لا ترتيب */ rank: number | null }

/** ترتيب الابن في كلّ برنامجٍ له: في حلقته، والحافظ في برنامجه. */
export async function standings(studentId: string, ranks: Ranks, db: PrismaClient = prisma): Promise<Standing[]> {
  const enrolls = await db.enrollment.findMany({ where: { studentId, endedAt: null }, select: { programId: true, circleId: true, circle: { select: { nameAr: true } }, program: { select: { key: true } } } });
  const progs = enrolls.flatMap((e) => (e.programId && e.program ? [{ programId: e.programId, key: e.program.key, circle: e.program.key !== "MUDDAKIR" && e.circleId ? { id: e.circleId, name: e.circle!.nameAr } : null }] : []));
  if (await db.muddakirProfile.findUnique({ where: { studentId }, select: { studentId: true } })) {
    const programId = await muddakirProgramId(db);
    const p = progs.some((x) => x.programId === programId) ? null : await db.program.findUnique({ where: { id: programId }, select: { key: true } });
    if (p) progs.push({ programId, circle: null, key: p.key });
  }
  return Promise.all(progs.map(async (p) => {
    const key = p.circle?.id ?? p.programId;
    if (!ranks.has(key)) ranks.set(key, (p.circle ? rankCircle(p.circle.id, db) : rankProgram(p.programId, db)).then(earners));
    const rows = await ranks.get(key)!;
    return { place: p.circle?.name ?? programName(p.key), rows, rank: rows.findIndex((r) => r.studentId === studentId) + 1 || null };
  }));
}

export interface FamilyChild {
  studentId: string; name: string; points: number;
  /** لكلّ برنامجٍ له ترتيبه فيه. */ places: { place: string; rank: number | null }[];
  /** أوجه الحفظ الجديد في الشهر الهجريّ. */ faces: number;
  /** حضوره في آخر ثلاثين يوماً، والمعذور لا يُحسب عليه. */ attendance: number | null;
}

/** ملخّص الأبناء كلّهم في صفحة وليّ الأمر. */
export async function familyOf(guardianId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<FamilyChild[]> {
  const children = await childrenOf(guardianId, db);
  if (!children.length) return [];
  const ids = children.map((c) => c.studentId), today = makkahDayDate(now), from = addDays(today, 1 - ATTENDANCE_DAYS), month = monthOf(today);
  const calendar = await classCalendar(db, now), at = (iso: string) => new Date(`${iso}T00:00:00Z`), ranks: Ranks = new Map();
  const quranDays = await db.quranDay.findMany({ where: { closedAt: { not: null }, openedAt: { gte: new Date(`${from}T00:00:00+03:00`) } }, select: { id: true } });
  const [marks, learned, rows] = await Promise.all([
    attendanceMarks(db, calendar.dates({ gte: at(from), lte: at(today) }), quranDays.map((d) => d.id), ids),
    learnedFaces(db, today, calendar.isClassDay, ids),
    Promise.all(children.map(async (c) => ({ points: await getBalance(c.studentId, db), places: (await standings(c.studentId, ranks, db)).map(({ place, rank }) => ({ place, rank })) }))),
  ]);
  return children.map((c, i) => {
    const mine = marks.filter((m) => m.studentId === c.studentId && m.value);
    return {
      ...c, ...rows[i]!,
      faces: Math.round(learned.filter((l) => l.studentId === c.studentId && l.on >= month.from).reduce((a, l) => a + l.faces, 0)),
      attendance: mine.length ? Math.round((mine.filter((m) => m.value === 2).length / mine.length) * 100) : null,
    };
  });
}
