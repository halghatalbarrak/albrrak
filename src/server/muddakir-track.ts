import type { Prisma, PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { makkahDayDate } from "@/lib/makkah-day";
import { aerr, verr } from "./errors";
import { applyDueTrackChange, dateVal, dayShift, latestTrackRequest } from "./muddakir-day";
import { hafizAndSupervisor, notify, type NoticeData, type NoticeKind } from "./muddakir-notice";
import { activeHafizIds, muddakirProgramId } from "./muddakir-profile";
import { muddakirCaps } from "./muddakir-staff";
import { allowedTracks, assertCanActOnHafiz, logMeeting } from "./muddakir-supervisor";
import { pendingTrackRequest } from "./muddakir-track-pending";

// ═══════════════ تغيير المسار (§٤٫١): قرار مدير مُدَّكِر وحده ═══════════════
//
// الحافظ يطلب، والمشرف يكتب رأيه، والمدير يقبل أو يرفض، وله أن يغيّره بلا طلب. لا موافقة لإدارة المنصّة،
// ولها أن تفعل ما يفعله المدير كبقيّة البرنامج. يُطبَّق من الغد بمكّة، ويُعلَم الحافظ ومشرفه.

const TEXT_MAX = 500;
const textOf = (raw: unknown): string => {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text.length > TEXT_MAX) throw verr("trackTextTooLong");
  return text;
};

async function assertManager(db: PrismaClient, actorId: string): Promise<void> {
  const actor = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (!actor) throw aerr("userNotFound");
  if (!(await muddakirCaps(db, { id: actorId, roles: actor.roles })).manage) throw aerr("trackManagerOnly");
}

async function profileOf(db: PrismaClient, studentId: string, now: Date) {
  if (!(await activeHafizIds(db)).has(studentId)) throw verr("hafizNotEnrolledInMuddakir");
  await applyDueTrackChange(db, studentId, makkahDayDate(now));
  const profile = await db.muddakirProfile.findUnique({ where: { studentId }, select: { track: true, pendingTrack: true } });
  if (!profile) throw verr("hafizNotEnrolledInMuddakir");
  return profile;
}

async function tell(tx: Prisma.TransactionClient, studentId: string, kind: NoticeKind, data: NoticeData): Promise<void> {
  const { hafiz, supervisor } = await hafizAndSupervisor(tx, studentId);
  await notify(tx, [...hafiz, ...supervisor], kind, studentId, data);
}

/** يُعلّم الطلب مبتوتاً. false: سبقه غيره. */
async function claim(tx: Prisma.TransactionClient, req: { eventId: string; track: number }, studentId: string, decision: string, actorId: string, reason: string | null, now: Date): Promise<boolean> {
  await tx.muddakirTrackRequest.createMany({ data: [{ eventId: req.eventId, studentId, track: req.track }], skipDuplicates: true }); // طلبٌ أُرسل قبل هذا الجدول
  return (await tx.muddakirTrackRequest.updateMany({ where: { eventId: req.eventId, decision: null }, data: { decision, reason, decidedBy: actorId, decidedAt: now } })).count === 1;
}

/** المدير يقبل طلب الحافظ أو يرفضه. */
export async function decideTrack(args: { actorUserId: string; studentId: string; track: unknown; decision: "APPROVED" | "REJECTED"; reason?: unknown }, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  await assertManager(db, args.actorUserId);
  const profile = await profileOf(db, args.studentId, now);
  const req = await pendingTrackRequest(db, args.studentId, profile);
  // ما رآه المدير هو ما يُبتّ فيه، ولو أرسل الحافظ غيره بعد فتح الصفحة.
  if (!req || req.track !== args.track) throw verr("noTrackChangeRequest");
  const reason = textOf(args.reason) || null, ok = args.decision === "APPROVED";
  if (ok && !(await allowedTracks(db, await muddakirProgramId(db))).includes(req.track)) throw verr("trackNotAllowed");
  const day = dayShift(makkahDayDate(now), 1);
  await db.$transaction(async (tx) => {
    if (!(await claim(tx, req, args.studentId, args.decision, args.actorUserId, reason, now))) throw verr("noTrackChangeRequest");
    if (ok) await setPending(tx, args, req.track, day);
    await tell(tx, args.studentId, ok ? "TRACK_APPROVED" : "TRACK_REJECTED", { track: req.track, ...(ok ? { day } : {}), ...(reason ? { reason } : {}) });
  });
}

async function setPending(tx: Prisma.TransactionClient, a: { actorUserId: string; studentId: string }, track: number, day: string): Promise<void> {
  await tx.muddakirProfile.update({ where: { studentId: a.studentId }, data: { pendingTrack: track, effectiveFrom: dateVal(day) } });
  await logMeeting(tx, { actorId: a.actorUserId, studentId: a.studentId, deputy: false }, "TRACK", { n: track });
}

/** المدير يغيّر مسار أيّ حافظ بلا طلب. وإن كان له طلبٌ معلّق انتهى بهذا التغيير. */
export async function changeTrack(args: { actorUserId: string; studentId: string; track: unknown }, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ from: string }> {
  await assertManager(db, args.actorUserId);
  const profile = await profileOf(db, args.studentId, now);
  const { track } = args;
  if (typeof track !== "number" || !(await allowedTracks(db, await muddakirProgramId(db))).includes(track)) throw verr("trackNotAllowed");
  if (track === (profile.pendingTrack ?? profile.track)) throw verr("trackSame");
  const day = dayShift(makkahDayDate(now), 1);
  await db.$transaction(async (tx) => {
    const req = await latestTrackRequest(tx, args.studentId);
    if (req) await claim(tx, req, args.studentId, req.track === track ? "APPROVED" : "REPLACED", args.actorUserId, null, now);
    // رجوعٌ إلى مساره قبل حلول المقرَّر: يُلغى المقرَّر.
    if (track === profile.track) {
      await tx.muddakirProfile.update({ where: { studentId: args.studentId }, data: { pendingTrack: null, effectiveFrom: null } });
      await logMeeting(tx, { actorId: args.actorUserId, studentId: args.studentId, deputy: false }, "TRACK", { n: track });
    } else await setPending(tx, args, track, day);
    await tell(tx, args.studentId, "TRACK_CHANGED", { track, day });
  });
  return { from: day };
}

/** المشرف يكتب رأيه في الطلب، ولا يعتمده. */
export async function opineOnTrack(args: { actorUserId: string; studentId: string; text: unknown }, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  await assertCanActOnHafiz(db, args.actorUserId, args.studentId, { now });
  const opinion = textOf(args.text) || null;
  const req = await pendingTrackRequest(db, args.studentId, await profileOf(db, args.studentId, now));
  if (!req) throw verr("noTrackChangeRequest");
  const set = { opinion, opinionBy: opinion ? args.actorUserId : null, opinionAt: opinion ? now : null };
  await db.muddakirTrackRequest.upsert({ where: { eventId: req.eventId }, create: { eventId: req.eventId, studentId: args.studentId, track: req.track, ...set }, update: set });
}

export interface TrackRequestRow { studentId: string; name: string; track: number; requested: number; day: string; opinion: string | null; opinionBy: string | null }

/** طلبات المسار المعلّقة، الأحدث أوّلاً. الصلاحيّة على المسار. */
export async function listTrackRequests(db: PrismaClient = prisma, now: Date = new Date()): Promise<TrackRequestRow[]> {
  const today = dateVal(makkahDayDate(now));
  const asked = await db.muddakirEvent.findMany({ where: { type: "TRACK_CHANGE_REQUEST" }, distinct: ["studentId"], select: { studentId: true } });
  const enrolled = await activeHafizIds(db);
  const profiles = await db.muddakirProfile.findMany({ where: { studentId: { in: asked.map((a) => a.studentId).filter((id) => enrolled.has(id)) } }, select: { studentId: true, track: true, pendingTrack: true, effectiveFrom: true } });
  const found = (await Promise.all(profiles.map(async (p) => {
    // حلّ موعد المقرَّر ولم يفتح الحافظ صفحته بعد.
    const due = p.pendingTrack !== null && !!p.effectiveFrom && p.effectiveFrom <= today;
    const track = due ? p.pendingTrack! : p.track;
    const req = await pendingTrackRequest(db, p.studentId, { track, pendingTrack: due ? null : p.pendingTrack });
    return req ? [{ studentId: p.studentId, track, req }] : [];
  }))).flat().sort((a, b) => b.req.at.getTime() - a.req.at.getTime());
  const [students, users] = await Promise.all([
    db.student.findMany({ where: { id: { in: found.map((f) => f.studentId) } }, select: { id: true, user: { select: { nameAsInId: true } } } }),
    db.user.findMany({ where: { id: { in: found.flatMap((f) => (f.req.opinionBy ? [f.req.opinionBy] : [])) } }, select: { id: true, nameAsInId: true } }),
  ]);
  const name = new Map([...students.map((s) => [s.id, s.user.nameAsInId] as const), ...users.map((u) => [u.id, u.nameAsInId] as const)]);
  return found.map((f) => ({
    studentId: f.studentId, name: name.get(f.studentId) ?? "—", track: f.track, requested: f.req.track, day: makkahDayDate(f.req.at),
    opinion: f.req.opinion, opinionBy: f.req.opinionBy && (name.get(f.req.opinionBy) ?? "—"),
  }));
}
