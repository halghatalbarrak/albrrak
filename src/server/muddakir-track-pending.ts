import type { Prisma, PrismaClient } from "@prisma/client";

import { latestTrackRequest } from "./muddakir-day";
import { managersToTell, notify } from "./muddakir-notice";

type Db = PrismaClient | Prisma.TransactionClient;

export interface PendingTrack { eventId: string; track: number; at: Date; opinion: string | null; opinionBy: string | null }

/** طلب الحافظ الذي لم يُبتّ فيه: آخر ما أرسله، ما لم يكن هو مساره الآن أو المقرَّر له. */
export async function pendingTrackRequest(db: Db, studentId: string, profile: { track: number; pendingTrack: number | null }): Promise<PendingTrack | null> {
  const req = await latestTrackRequest(db, studentId);
  if (!req || req.track === profile.track || req.track === profile.pendingTrack) return null;
  const row = await db.muddakirTrackRequest.findUnique({ where: { eventId: req.eventId } });
  return row?.decision ? null : { ...req, opinion: row?.opinion ?? null, opinionBy: row?.opinionBy ?? null };
}

/** يسجّل ما وصل من طلبات المسار ويُعلم مدير البرنامج، مرّةً واحدة ولو أُعيد إرسالها. */
export async function noteTrackRequests(db: PrismaClient, studentId: string, clientEventIds: string[]): Promise<void> {
  if (!clientEventIds.length) return;
  for (const e of await db.muddakirEvent.findMany({ where: { studentId, clientEventId: { in: clientEventIds } }, select: { id: true, payload: true } })) {
    const track = (e.payload as { track?: unknown } | null)?.track;
    if (typeof track !== "number" || !Number.isInteger(track)) continue;
    const { count } = await db.muddakirTrackRequest.createMany({ data: [{ eventId: e.id, studentId, track }], skipDuplicates: true });
    if (count) await notify(db, await managersToTell(db), "TRACK_REQUESTED", studentId, { track });
  }
}
