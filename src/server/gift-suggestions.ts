import { MarketItemApproval, MarketScope, ProgramKey, type Prisma, type PrismaClient } from "@prisma/client";

import { newestFirst } from "@/lib/date-order";
import { pointsFor } from "@/lib/market-price";
import { prisma } from "@/lib/prisma";
import { verr } from "./errors";
import { emitEvent } from "./events";
import { assertMarketAdmin, resolveCodeTarget, validRiyal } from "./market";
import { getMarketPricing } from "./market-settings";

// «اقتراح هدية»: الطالب يقترح، والإدارة تقبل فتصير جائزةً في البيدر أو ترفض، بسببٍ في الحالين.
// لا يرى الطالب اقتراح غيره، ولا يمسّ شيءٌ هنا رصيداً.

export const MAX_PENDING = 3;
const DECIDED_SHOWN = 20;

export interface MySuggestion {
  id: string;
  nameAr: string;
  reason: string | null;
  status: MarketItemApproval;
  decisionReason: string | null;
  createdAt: string;
  /** قرارٌ لم يره الطالب بعد. */
  fresh: boolean;
}

const view = (r: { id: string; nameAr: string; reason: string | null; status: MarketItemApproval; decisionReason: string | null; createdAt: Date; decidedAt: Date | null; seenAt: Date | null }): MySuggestion => ({
  id: r.id, nameAr: r.nameAr, reason: r.reason, status: r.status, decisionReason: r.decisionReason, createdAt: r.createdAt.toISOString(), fresh: !!r.decidedAt && !r.seenAt,
});

/** اقتراحات الطالب نفسه، أو ابنٍ لوليّ أمره (`studentId`). */
export async function listSuggestions(viewerUserId: string, studentId?: string, db: PrismaClient = prisma): Promise<MySuggestion[]> {
  const id = await resolveCodeTarget(viewerUserId, studentId, db);
  return (await db.giftSuggestion.findMany({ where: { studentId: id }, orderBy: { createdAt: "desc" } })).map(view);
}

export async function addSuggestion(userId: string, b: { nameAr?: unknown; reason?: unknown }, db: PrismaClient = prisma): Promise<MySuggestion> {
  const studentId = await resolveCodeTarget(userId, undefined, db);
  const nameAr = typeof b.nameAr === "string" ? b.nameAr.trim() : "", reason = (typeof b.reason === "string" && b.reason.trim()) || null;
  if (!nameAr) throw verr("suggestionNameRequired");
  if (nameAr.length > 80 || (reason?.length ?? 0) > 300) throw verr("suggestionTooLong");
  return db.$transaction(async (tx) => {
    // اقتراحان معاً: الثاني ينتظر الأوّل، فلا يُتجاوز الحدّ.
    await tx.$queryRaw`SELECT 1 FROM "Student" WHERE "id" = ${studentId} FOR UPDATE`;
    if ((await tx.giftSuggestion.count({ where: { studentId, status: MarketItemApproval.PENDING } })) >= MAX_PENDING) throw verr("suggestionLimit");
    const row = await tx.giftSuggestion.create({ data: { studentId, nameAr, reason } });
    await emitEvent(tx, { type: "GIFT_SUGGESTED", subjectType: "Student", subjectId: studentId, actorId: userId, payload: { suggestionId: row.id } });
    return view(row);
  });
}

/** رأى الطالب قرارات اقتراحاته: يزول تنبيهها. */
export async function markSuggestionsSeen(userId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  const studentId = await resolveCodeTarget(userId, undefined, db);
  await db.giftSuggestion.updateMany({ where: { studentId, decidedAt: { not: null }, seenAt: null }, data: { seenAt: now } });
}

// ── الإدارة ──
export interface AdminSuggestion extends Omit<MySuggestion, "fresh"> { studentName: string; hafiz: boolean; decidedAt: string | null }

export const countPendingSuggestions = (db: PrismaClient = prisma): Promise<number> => db.giftSuggestion.count({ where: { status: MarketItemApproval.PENDING } });

/** ما ينتظر كلّه، وآخر ما بُتّ فيه. */
export async function listSuggestionsForAdmin(actorId: string, db: PrismaClient = prisma): Promise<{ pending: AdminSuggestion[]; decided: AdminSuggestion[] }> {
  await assertMarketAdmin(actorId, db);
  const [waiting, done] = await Promise.all([
    db.giftSuggestion.findMany({ where: { status: MarketItemApproval.PENDING } }),
    db.giftSuggestion.findMany({ where: { status: { not: MarketItemApproval.PENDING } }, orderBy: { decidedAt: "desc" }, take: DECIDED_SHOWN }),
  ]);
  const students = new Map((await db.student.findMany({
    where: { id: { in: [...waiting, ...done].map((r) => r.studentId) } },
    select: { id: true, user: { select: { nameAsInId: true } }, enrollments: { where: { endedAt: null, program: { key: ProgramKey.MUDDAKIR } }, select: { id: true } } },
  })).map((s) => [s.id, s]));
  const row = (r: (typeof waiting)[number]): AdminSuggestion => {
    const { id, nameAr, reason, status, decisionReason, createdAt } = view(r), s = students.get(r.studentId);
    return { id, nameAr, reason, status, decisionReason, createdAt, studentName: s?.user.nameAsInId ?? "—", hafiz: !!s?.enrollments.length, decidedAt: r.decidedAt?.toISOString() ?? null };
  };
  return { pending: newestFirst(waiting, (r) => r.createdAt).map(row), decided: done.map(row) };
}

/** لمن تظهر الجائزة: `STUDENT` صاحب الاقتراح وحده. */
export const SHOW_TO = ["ALL", "CIRCLES", "MUDDAKIR", "STUDENT"] as const;

export interface Decision { approve: boolean; reason?: unknown; priceRiyal?: unknown; pricePoints?: unknown; stock?: unknown; showTo?: unknown }

/** يبتّ في اقتراحٍ مرّةً واحدة. القبول ينشئ جائزةً للإدارة بسعرها ونقاطها وكميتها. */
export async function decideSuggestion(actorId: string, id: string, d: Decision, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  await assertMarketAdmin(actorId, db);
  const reason = typeof d.reason === "string" ? d.reason.trim() : "";
  if (!reason) throw verr("suggestionReasonRequired");
  await db.$transaction(async (tx) => {
    const s = await tx.giftSuggestion.findUnique({ where: { id } });
    if (!s) throw verr("suggestionNotFound");
    const status = d.approve ? MarketItemApproval.APPROVED : MarketItemApproval.REJECTED;
    const { count } = await tx.giftSuggestion.updateMany({ where: { id, status: MarketItemApproval.PENDING }, data: { status, decisionReason: reason, decidedById: actorId, decidedAt: now } });
    if (!count) throw verr("suggestionDecided");
    if (d.approve) {
      const item = await tx.marketItem.create({ data: { nameAr: s.nameAr, ...(await priced(d, tx)), ...shownTo(d.showTo, s.studentId) } });
      await tx.giftSuggestion.update({ where: { id }, data: { marketItemId: item.id } });
      await tx.auditLog.create({ data: { action: "CREATE", entity: "MarketItem", entityId: item.id, actorId, label: item.nameAr } });
    }
    await emitEvent(tx, { type: d.approve ? "GIFT_SUGGESTION_APPROVED" : "GIFT_SUGGESTION_REJECTED", subjectType: "Student", subjectId: s.studentId, actorId, payload: { suggestionId: id } });
  });
}

async function priced(d: Decision, tx: Prisma.TransactionClient) {
  const priceRiyal = validRiyal(d.priceRiyal);
  if (priceRiyal === null) throw verr("marketRiyalInvalid");
  const pricePoints = d.pricePoints ?? pointsFor(priceRiyal, await getMarketPricing(tx));
  if (typeof pricePoints !== "number" || !Number.isInteger(pricePoints) || pricePoints < 1) throw verr("marketValuePositiveInt");
  if (typeof d.stock !== "number" || !Number.isInteger(d.stock) || d.stock < 1) throw verr("marketStockPositive");
  return { priceRiyal, pricePoints, stock: d.stock };
}

function shownTo(to: unknown, studentId: string): { scope: MarketScope; targetStudentId?: string } {
  if (!SHOW_TO.includes(to as (typeof SHOW_TO)[number])) throw verr("fieldRequiredOrInvalid");
  return to === "STUDENT" ? { scope: MarketScope.ALL, targetStudentId: studentId } : { scope: to as MarketScope };
}
