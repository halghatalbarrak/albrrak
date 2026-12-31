import { PointGrantSource, type PointEntry, type Prisma, type PrismaClient } from "@prisma/client";

import type { PointEntryDraft, PointRule } from "@/lib/points";
import { emitEvent } from "./events";

// دفتر أسباب النقاط (PointEntry) فوق حركات الرصيد (PointTransaction): لكلّ استحقاقٍ سطرٌ قائمٌ واحد
// (الطالب + البند + المرجع) بسببه وأرقامه، والصفر سطرٌ بلا حركة. الرصيد لا ينزل تحت الصفر، ولا يُحذف سطر:
// ما تغيّر يُعكس بحركةٍ مقابلة. من يستدعي هذا الملفّ يفتح المعاملة.

type Tx = Prisma.TransactionClient;
/** بنودٌ نظاميّة: المقدار في الحركة لا فيها، ولا تُعرض في «بنود النقاط». */
export const POINTS_ITEM_PREFIX = "system-points-";
const ITEM_NAMES: Record<PointRule, string> = {
  WARD: "ورد اليوم", REVIEW: "المراجعة", STREAK: "المداومة", RECITATION: "سرد المرحلة",
  QURAN_ABSENT: "الغياب عن برنامج الحصاد", MEETING_ABSENT: "الغياب عن اللقاء الأسبوعيّ", QURAN_DAY: "برنامج الحصاد", LISTENER: "التسميع لحافظ", HASAD: "اختبارات الحصاد",
};
const itemId = (rule: PointRule) => `${POINTS_ITEM_PREFIX}${rule.toLowerCase().replace("_", "-")}`;
/** ما ليس من نقاط الحلقات. */
export const MUDDAKIR_ITEM_IDS: string[] = (["WARD", "REVIEW", "STREAK", "RECITATION", "QURAN_ABSENT", "MEETING_ABSENT", "QURAN_DAY", "LISTENER"] as const).map(itemId);

export const lockStudentRow = (tx: Tx, studentId: string) => tx.$queryRaw`SELECT 1 FROM "Student" WHERE "id" = ${studentId} FOR UPDATE`;
const dateVal = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const balanceOf = async (tx: Tx, studentId: string) =>
  Math.max(0, (await tx.pointTransaction.aggregate({ where: { studentId }, _sum: { amount: true } }))._sum.amount ?? 0);

async function move(tx: Tx, studentId: string, rule: PointRule, amount: number, actorId: string | null): Promise<{ id: string; amount: number } | null> {
  const real = amount < 0 ? -Math.min(-amount, await balanceOf(tx, studentId)) : amount;
  if (!real) return null;
  await tx.pointItem.createMany({ data: [{ id: itemId(rule), nameAr: ITEM_NAMES[rule], value: 1, grantSource: PointGrantSource.AUTO }], skipDuplicates: true });
  return tx.pointTransaction.create({ data: { studentId, pointItemId: itemId(rule), amount: real, grantSource: PointGrantSource.AUTO, grantedByUserId: actorId }, select: { id: true, amount: true } });
}

/** يقيّد استحقاقاً مرّةً واحدة. null: قائمٌ من قبل. */
export async function postPoints(tx: Tx, studentId: string, e: PointEntryDraft, actorId: string | null = null): Promise<PointEntry | null> {
  await lockStudentRow(tx, studentId);
  const key = { studentId, rule: e.rule, ref: e.ref };
  const rows = await tx.pointEntry.findMany({ where: key });
  if (rows.some((r) => !r.reversedAt)) return null;
  // عُكس من قبل ولم يُستردّ كلّه لأنّه صُرف: ما بقي عنده يُحسب من الجديد.
  const kept = rows.reduce((a, r) => a + r.amount + r.reversedAmount, 0);
  const due = e.amount > 0 ? Math.max(0, e.amount - Math.max(0, kept)) : e.amount;
  const txn = await move(tx, studentId, e.rule, due, actorId);
  const facts = { ...e.facts, ...(e.amount < 0 && (txn?.amount ?? 0) !== e.amount ? { asked: -e.amount } : {}) };
  const row = await tx.pointEntry.create({
    data: { ...key, day: dateVal(e.day), code: e.code, facts, amount: txn?.amount ?? 0, transactionId: txn?.id ?? null },
  });
  if (txn) await emitEvent(tx, { type: "POINTS_GRANTED_AUTO", subjectType: "Student", subjectId: studentId, actorId, payload: { rule: e.rule, ref: e.ref, code: e.code, amount: txn.amount } });
  return row;
}

/** يعكس سطراً قائماً بحركةٍ مقابلة. */
export async function reversePoints(tx: Tx, entry: PointEntry, actorId: string | null = null): Promise<boolean> {
  await lockStudentRow(tx, entry.studentId);
  const { count } = await tx.pointEntry.updateMany({ where: { id: entry.id, reversedAt: null }, data: { reversedAt: new Date(), reversedById: actorId } });
  if (!count) return false;
  const txn = entry.amount ? await move(tx, entry.studentId, entry.rule as PointRule, -entry.amount, actorId) : null;
  if (txn) {
    await tx.pointEntry.update({ where: { id: entry.id }, data: { reversalId: txn.id, reversedAmount: txn.amount } });
    await emitEvent(tx, { type: "POINTS_REVERSED_AUTO", subjectType: "Student", subjectId: entry.studentId, actorId, payload: { rule: entry.rule, ref: entry.ref, amount: txn.amount } });
  }
  return true;
}

/** يطابق القائم بالمستحقّ: يعكس ما زال سببه أو تغيّر، ويقيّد الناقص. تغيّر القيمة وحدها لا يمسّ ما قُيّد. */
export async function reconcilePoints(tx: Tx, studentId: string, live: PointEntry[], wanted: readonly PointEntryDraft[], actorId: string | null = null): Promise<void> {
  const same = (r: PointEntry, w: PointEntryDraft) => r.rule === w.rule && r.ref === w.ref && r.code === w.code;
  const stale = live.filter((r) => !wanted.some((w) => same(r, w)));
  // ردّ الخصم أوّلاً، فلا يُقصّ ما يُستردّ بلا حاجة.
  for (const r of stale.sort((a, b) => a.amount - b.amount)) await reversePoints(tx, r, actorId);
  for (const w of wanted) if (!live.some((r) => same(r, w))) await postPoints(tx, studentId, w, actorId);
}

export const liveEntries = (db: PrismaClient | Tx, where: Prisma.PointEntryWhereInput) => db.pointEntry.findMany({ where: { ...where, reversedAt: null } });
