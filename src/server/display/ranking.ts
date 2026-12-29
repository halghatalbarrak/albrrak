import { type Prisma, type PrismaClient, type ProgramKey } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { enrolledIn } from "../admin-modes";
import { inTrialIds } from "../muddakir-trial-period";

// ═══════════════ ترتيب الطلاب بالنقاط (ش٢) ═══════════════
//
// النقاط = الرصيد الإجماليّ من الحصاد (SUM(PointTransaction.amount)) — فالنقاط لا تُنسَب إلى برنامجٍ
// بنظافة (لا programId على PointTransaction، والمنح اليدويّ بلا حدث). المشاركون = أصحاب الالتحاق
// النشط (endedAt=null) في البرنامج/الحلقة، المُفعَّلون (user.isActive). المعطَّلون وغير الملتحقين
// لا يظهرون. الترتيب تنازليٌّ بالنقاط ثمّ بالاسم. ومن نقاطه صفرٌ أو أقلّ لا يُعرض اسمه (`earners`)، ويُحسب في متوسّط حلقته.

/** من يُعرض على الشاشات: من له نقاط. */
export const earners = (rows: RankRow[]): RankRow[] => rows.filter((r) => r.points > 0);

export interface RankRow { studentId: string; name: string; circle: string | null; points: number }

/** المعلّق مؤقّتاً من مُدَّكِر خارج الترتيب إلى أن يعود. */
const PAUSED_HAFIZ: Prisma.EnrollmentWhereInput = { suspendedAt: { not: null }, program: { key: "MUDDAKIR" } };

async function rankBy(filter: Prisma.EnrollmentWhereInput, db: PrismaClient, limit?: number): Promise<RankRow[]> {
  const [all, trial] = await Promise.all([db.enrollment.findMany({
    where: { endedAt: null, ...filter, NOT: PAUSED_HAFIZ, student: { user: { isActive: true } } },
    select: { studentId: true, circle: { select: { nameAr: true } }, student: { select: { user: { select: { nameAsInId: true } } } } },
  }), inTrialIds(db)]);
  const enrolls = all.filter((e) => !trial.has(e.studentId)); // المستجدّ لا يظهر في الترتيب، ونقاطه كالمعتاد (§٢٠)
  const ids = enrolls.map((e) => e.studentId);
  if (!ids.length) return [];
  const sums = await db.pointTransaction.groupBy({ by: ["studentId"], where: { studentId: { in: ids } }, _sum: { amount: true } });
  const pts = new Map(sums.map((s) => [s.studentId, s._sum.amount ?? 0]));
  const rows = enrolls.map((e) => ({ studentId: e.studentId, name: e.student.user.nameAsInId, circle: e.circle?.nameAr ?? null, points: pts.get(e.studentId) ?? 0 }));
  rows.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name, "ar"));
  return limit != null ? rows.slice(0, limit) : rows;
}

/** ترتيب كل مشاركي برنامجٍ (كاملاً) بالرصيد الإجماليّ. */
export function rankProgram(programId: string, db: PrismaClient = prisma): Promise<RankRow[]> {
  return rankBy({ programId }, db);
}

/** ترتيب مشاركي حلقةٍ بلا حفّاظ مُدَّكِر (كاملاً — القاطع يُقصّه المستدعي). */
export function rankCircle(circleId: string, db: PrismaClient = prisma): Promise<RankRow[]> {
  return rankBy({ circleId, ...enrolledIn("circles") }, db);
}

/** ترتيب طلاب حلقاتِ وقتٍ واحد، كلّ برنامجٍ على حدة (لا خلط بين البرامج، §٤). البرنامج الأكثر طلاباً أوّلاً. */
export async function rankCircleSlot(circleIds: string[], db: PrismaClient = prisma): Promise<{ key: ProgramKey; rows: RankRow[] }[]> {
  if (!circleIds.length) return [];
  const used = await db.enrollment.groupBy({ by: ["programId"], where: { ...enrolledIn("circles"), circleId: { in: circleIds }, programId: { not: null } } });
  const programs = await db.program.findMany({ where: { id: { in: used.map((u) => u.programId!) } }, select: { id: true, key: true } });
  const out = await Promise.all(programs.map(async (p) => ({ key: p.key, rows: await rankBy({ programId: p.id, circleId: { in: circleIds } }, db).then(earners) })));
  return out.filter((p) => p.rows.length).sort((a, b) => b.rows.length - a.rows.length);
}

/** منافسة الحلقات: متوسّط نقاط الطالب في كلّ حلقة، ليتساوى الكبير والصغير. حلقةٌ بلا طلابٍ أو متوسّطها صفرٌ لا تظهر. */
export async function circleAverages(circles: { id: string; nameAr: string }[], db: PrismaClient = prisma): Promise<{ rank: number; name: string; average: number; students: number }[]> {
  const rows = await Promise.all(circles.map(async (c) => { const r = await rankCircle(c.id, db); return { name: c.nameAr, students: r.length, average: r.length ? Math.round(r.reduce((t, x) => t + x.points, 0) / r.length) : 0 }; }));
  return rows.filter((r) => r.average > 0).sort((a, b) => b.average - a.average || a.name.localeCompare(b.name, "ar")).map((r, i) => ({ rank: i + 1, ...r }));
}
