import { StudentState, type PrismaClient, type Role } from "@prisma/client";

import { makkahDayStart } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import { notMuddakirOnly } from "./admin-modes";
import { buildFollowUp, followUpScope, getActiveStudentsInCircles } from "./dashboard";
import { aerr, verr } from "./errors";
import type { FollowReason } from "./follow-ups";

type Actor = { id: string; roles: Role[] };
export const FOLLOW_NOTE_MAX = 500;

/** يحفظ المتابعة بأسباب الطالب الحاليّة كما يحسبها الخادم. المعلّم لطلاب حلقاته وحدهم. */
export async function markFollowed(actor: Actor, body: { studentId?: unknown; note?: unknown }, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ id: string }> {
  if (typeof body.studentId !== "string" || (body.note != null && typeof body.note !== "string")) throw verr("invalidInput");
  const { studentId } = body, note = body.note?.trim() || null;
  if (note && note.length > FOLLOW_NOTE_MAX) throw verr("invalidInput");
  const circles = await followUpScope(actor.roles, actor.id, db);
  const student = (await getActiveStudentsInCircles(circles, db)).filter((s) => s.studentId === studentId);
  let reasons: FollowReason[] = (await buildFollowUp(student, makkahDayStart(now), db))[0]?.reasons ?? [];
  if (!student.length) {
    // من ينتظر القراءة أو القبول بلا حلقة: للإدارة وحدها.
    const waiting = circles === null && await db.student.findFirst({
      where: { ...notMuddakirOnly, id: studentId, deletedAt: null, state: { in: [StudentState.AWAITING_READING_TEST, StudentState.PENDING_ACCEPTANCE] } }, select: { state: true },
    });
    if (!waiting) throw aerr("studentOutOfScope");
    reasons = [waiting.state === StudentState.AWAITING_READING_TEST ? "AWAITING_READING" : "AWAITING_ACCEPTANCE"];
  }
  if (!reasons.length) throw verr("followUpGone");
  return db.followUpDone.create({ data: { studentId, reasons, note, doneBy: actor.id, createdAt: now }, select: { id: true } });
}

/** التراجع: لمن سجّلها، أو للإدارة. */
export async function undoFollowed(actor: Actor, id: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  if (typeof id !== "string") throw verr("invalidInput");
  const all = (await followUpScope(actor.roles, actor.id, db)) === null;
  const { count } = await db.followUpDone.updateMany({ where: { id, undoneAt: null, ...(all ? {} : { doneBy: actor.id }) }, data: { undoneAt: now } });
  if (!count) throw verr("followUpGone");
}
