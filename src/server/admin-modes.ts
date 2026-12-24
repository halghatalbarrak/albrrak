/**
 * فصل وضعَي الإدارة في الخادم: ما يُعدّ في «الحلقات» وما يُعدّ في «المُدَّكِر».
 * من كان في الاثنين (حافظٌ له حلقة) تُحسب بيانات حلقته هنا، ووردُه ونقاط ورده هناك.
 */
import { ProgramKey, TimeSlot, type Prisma, type PrismaClient } from "@prisma/client";
import { MUDDAKIR_AUTO_EVENTS } from "./muddakir-config";

/** وضع «الحلقات» = حلقات العصر والمغرب. */
export const CIRCLES_MODE = { deletedAt: null, timeSlot: { in: [TimeSlot.ASR, TimeSlot.MAGHRIB] } } satisfies Prisma.CircleWhereInput;

/** كلّ طالبٍ إلّا من كان قيده في المُدَّكِر وحده بلا حلقة. */
export const notMuddakirOnly = {
  enrollments: { none: { endedAt: null, circleId: null, program: { key: ProgramKey.MUDDAKIR } } },
} satisfies Prisma.StudentWhereInput;

/** يُسقط ما مُنح عن ورد المُدَّكِر: ليس من نقاط الحلقات. */
export async function withoutMuddakirPoints<T extends { id: string }>(db: PrismaClient, rows: T[]): Promise<T[]> {
  if (!rows.length) return rows;
  const grants = await db.autoGrant.findMany({
    where: { pointTransactionId: { in: rows.map((r) => r.id) }, eventType: { in: [...MUDDAKIR_AUTO_EVENTS] } },
    select: { pointTransactionId: true },
  });
  const ward = new Set(grants.map((g) => g.pointTransactionId));
  return rows.filter((r) => !ward.has(r.id));
}
