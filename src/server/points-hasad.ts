import type { HasadCase, Prisma } from "@prisma/client";

import { makkahDayDate } from "@/lib/makkah-day";
import { hasadPoints } from "@/lib/points";
import { postPoints } from "./points-ledger";
import { pointsValues } from "./points-values";

/** نقاط الحصاد (الحكم ١٠): مرّةً لكلّ استحقاق. والرسوب سطرٌ بلا نقاط لكلّ محاولة. */
export async function payHasad(tx: Prisma.TransactionClient, c: HasadCase, a: { attemptNo: number; rank: string; actorId: string }): Promise<void> {
  const due = hasadPoints(c.kind, a.rank, await pointsValues(tx));
  if (!due) return;
  const stage = await tx.stage.findUnique({ where: { id: c.refId }, select: { nameAr: true } });
  await postPoints(tx, c.studentId, {
    rule: "HASAD", ref: a.rank === "FAIL" ? `${c.id}:${a.attemptNo}` : c.id, day: makkahDayDate(new Date()), code: due.code, amount: due.amount,
    facts: { ...due.facts, attempt: a.attemptNo, ...(stage ? { label: stage.nameAr } : {}) },
  }, a.actorId);
}
