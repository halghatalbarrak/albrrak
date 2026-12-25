import { Role, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { verr } from "./errors";
import { estimateKhatmDates, type KhatmResult } from "./estimate-khatm";
import { assertReadsKhatm } from "./student-access";

const ADMIN_ROLES: Role[] = [Role.SUPER_ADMIN, Role.CIRCLE_MANAGER, Role.REGISTRAR];
const MAX = 100;

/** بطاقات الختمة لمن يحقّ للسائل رؤيتهم، و٤٠٣ إن كان فيهم غيرهم. و«me» الطالب نفسه. */
export async function readKhatmCards(actor: { id: string; roles: Role[] }, wanted: string[], db: PrismaClient = prisma): Promise<Record<string, KhatmResult>> {
  const ids = [...new Set(wanted)];
  if (!ids.length || ids.length > MAX) throw verr("invalidInput");
  const me = ids.includes("me") ? await db.student.findFirst({ where: { userId: actor.id, deletedAt: null }, select: { id: true } }) : null;
  const others = ids.filter((id) => id !== "me");
  if (others.length) await assertReadsKhatm(actor, others, ADMIN_ROLES, db);
  const khatm = await estimateKhatmDates([...others, ...(me ? [me.id] : [])], new Date(), db);
  return Object.fromEntries([...others.map((id) => [id, khatm.get(id)!] as const), ...(me ? [["me", khatm.get(me.id)!] as const] : [])]);
}
