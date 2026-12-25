/**
 * فصل وضعَي الإدارة في الخادم: ما يُعدّ في «الحلقات» وما يُعدّ في «المُدَّكِر».
 * الفصل بالقيد لا بالحلقة: طالب المُدَّكِر في «المُدَّكِر» وحده ولو كانت له حلقة (قرار المدير، ديسمبر ٢٠٢٦).
 * ومن له قيدٌ في الاثنين يظهر في كلٍّ منهما بقيده الخاصّ. عرضٌ وصلاحيّة، ولا يُعدَّل بيان.
 */
import type { AdminMode } from "@/lib/admin-mode";
import { ProgramKey, TimeSlot, type Prisma, type PrismaClient } from "@prisma/client";
import { MUDDAKIR_AUTO_EVENTS } from "./muddakir-config";
import { MUDDAKIR_ITEM_IDS } from "./points-ledger";

/** قيدٌ نشطٌ في هذا الجانب: المُدَّكِر، أو ما عداه. القاعدة الواحدة للفصل، ولا تُكتب في مكانٍ آخر. */
export const enrolledIn = (mode: AdminMode): Prisma.EnrollmentWhereInput => mode === "muddakir"
  ? { endedAt: null, program: { key: ProgramKey.MUDDAKIR } }
  : { endedAt: null, AND: [{ OR: [{ programId: null }, { program: { key: { not: ProgramKey.MUDDAKIR } } }] }] };

/** طالبٌ في هذا الجانب. من له قيدٌ في الاثنين ففيهما، ومن لا قيد له بعد (الطالب الجديد) ففي الحلقات. الشرط داخل AND فلا يطغى عليه شرطٌ على enrollments يُضاف بجانبه. */
export const studentIn = (mode: AdminMode): Prisma.StudentWhereInput => mode === "muddakir"
  ? { AND: [{ enrollments: { some: enrolledIn("muddakir") } }] }
  : { AND: [{ OR: [{ enrollments: { some: enrolledIn("circles") } }, { enrollments: { none: enrolledIn("muddakir") } }] }] };

/** حلقةٌ في هذا الجانب: في المُدَّكِر ما فيها حافظ، وفي الحلقات ما عدا حلقةً كلُّ من فيها حفّاظ. */
export const circleIn = (mode: AdminMode): Prisma.CircleWhereInput => mode === "muddakir"
  ? { AND: [{ enrollments: { some: { ...enrolledIn("muddakir"), student: { deletedAt: null } } } }] }
  : { AND: [{ OR: [{ enrollments: { some: enrolledIn("circles") } }, { enrollments: { none: enrolledIn("muddakir") } }] }] };

/** وضع «الحلقات» = حلقات العصر والمغرب. */
export const CIRCLES_MODE = { deletedAt: null, timeSlot: { in: [TimeSlot.ASR, TimeSlot.MAGHRIB] }, ...circleIn("circles") } satisfies Prisma.CircleWhereInput;

/** الجانب من رابط الطلب: الحلقات ما لم يُطلب المُدَّكِر صراحةً. */
export const modeOf = (req: Request): AdminMode => (new URL(req.url).searchParams.get("mode") === "muddakir" ? "muddakir" : "circles");

/** من هؤلاء الطلاب من هو في هذا الجانب. */
export async function idsIn(mode: AdminMode, ids: string[], db: PrismaClient): Promise<Set<string>> {
  return new Set((await db.student.findMany({ where: { id: { in: ids }, ...studentIn(mode) }, select: { id: true } })).map((s) => s.id));
}

/** يُسقط ما مُنح عن ورد المُدَّكِر: ليس من نقاط الحلقات. */
export async function withoutMuddakirPoints<T extends { id: string }>(db: PrismaClient, rows: T[]): Promise<T[]> {
  if (!rows.length) return rows;
  const ids = rows.map((r) => r.id);
  const [grants, moves] = await Promise.all([
    db.autoGrant.findMany({ where: { pointTransactionId: { in: ids }, eventType: { in: [...MUDDAKIR_AUTO_EVENTS] } }, select: { pointTransactionId: true } }),
    db.pointTransaction.findMany({ where: { id: { in: ids }, pointItemId: { in: MUDDAKIR_ITEM_IDS } }, select: { id: true } }),
  ]);
  const ward = new Set([...grants.map((g) => g.pointTransactionId), ...moves.map((m) => m.id)]);
  return rows.filter((r) => !ward.has(r.id));
}
