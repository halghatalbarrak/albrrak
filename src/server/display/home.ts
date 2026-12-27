import { createHash, randomBytes } from "node:crypto";

import { type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { splitDisplayName } from "@/lib/display-name";
import { programName } from "@/i18n/ar/gamification";
import type { Actor } from "@/server/auth";
import { getBalance } from "@/server/economy";
import { aerr, verr } from "@/server/errors";
import { listBadgeDefinitions, listStudentBadges } from "@/server/gamification/badges";
import { studentDayMarks } from "@/server/gamification/day-marks";
import { buildMotivations } from "@/server/gamification/motivation";
import { computeStreak } from "@/server/gamification/streak";
import { assertMyChild } from "@/server/kid-mode";
import { muddakirProgramId } from "@/server/muddakir-profile";
import { earners, rankCircle, rankProgram } from "./ranking";
import { badgeMark, BUILD, DEFAULT_SLIDE_SEC, background } from "./render";

// ═══════════════ شاشة البيت (DISPLAY_SCREEN_RULES §١٣) ═══════════════
// لوليّ الأمر وحده: يعاينها في حسابه، أو يربط بها تلفازه برمز QR. لا رابط لها ولا يراها المدير.
// التلفاز يحمل رمزه السرّيّ، ورمز QR غيرُه: من صوّره لا يفتح به الشاشة. والقاعدة تحفظ بصمتيهما وحدهما.

const HOME_TOP = 10, PAIR_MINUTES = 10, REFRESH_SEC = 60; // فكّ الربط يظهر على التلفاز خلال دقيقة
const sha = (x: string) => createHash("sha256").update(x).digest("hex");
const secret = () => randomBytes(24).toString("base64url");
const LINKED = { status: { not: "UNLINKED" as const }, student: { deletedAt: null } };

// ── المعروض ──
interface SonProgram { programId: string; circleId: string | null; key: string }

async function sonPrograms(studentId: string, db: PrismaClient): Promise<SonProgram[]> {
  const enrolls = await db.enrollment.findMany({ where: { studentId, endedAt: null }, select: { programId: true, circleId: true, program: { select: { key: true } } } });
  const progs: SonProgram[] = enrolls.filter((e) => e.programId && e.program).map((e) => ({ programId: e.programId!, circleId: e.program!.key === "MUDDAKIR" ? null : e.circleId, key: e.program!.key }));
  if (await db.muddakirProfile.findUnique({ where: { studentId }, select: { studentId: true } })) {
    const programId = await muddakirProgramId(db);
    const p = progs.some((x) => x.programId === programId) ? null : await db.program.findUnique({ where: { id: programId }, select: { key: true } });
    if (p) progs.push({ programId, circleId: null, key: p.key });
  }
  return progs;
}

/** الابن ونقاطه وترتيبه، والعشرة الأوائل في حلقته (أو برنامجه إن كان بلا حلقة): شريحةٌ لكلّ برنامج، بلا معرّفات. */
export async function homeData(studentId: string, db: PrismaClient = prisma, now: Date = new Date()) {
  const [student, balance, badges, marks, programs, bg, defs] = await Promise.all([
    db.student.findUnique({ where: { id: studentId }, select: { user: { select: { nameAsInId: true } } } }),
    getBalance(studentId, db), listStudentBadges(studentId, db), studentDayMarks(studentId, db, now), sonPrograms(studentId, db), background(db), listBadgeDefinitions(db, { activeOnly: true }),
  ]);
  const name = splitDisplayName(student?.user.nameAsInId ?? "").display;
  const streak = computeStreak(marks).current;
  const motivation = buildMotivations({ streakCurrent: streak, doneToday: marks[marks.length - 1]?.status === "COMPLETE", nearestBadge: null, currentStation: null })[0]?.text ?? null;
  const next = defs.find((d) => !badges.some((b) => b.badgeDefId === d.id));
  const slides = await Promise.all(programs.map(async (p) => {
    const rows = earners(p.circleId ? await rankCircle(p.circleId, db) : await rankProgram(p.programId, db));
    return {
      type: "home", programNameAr: programName(p.key), durationSec: DEFAULT_SLIDE_SEC,
      son: { name, points: balance, rank: rows.findIndex((r) => r.studentId === studentId) + 1 || null, streak, motivation, badges: badges.map(badgeMark), nextBadge: next ? { ...badgeMark(next), descAr: next.descAr } : null },
      top: rows.slice(0, HOME_TOP).map((r, i) => ({ rank: i + 1, name: splitDisplayName(r.name).display, points: r.points, isSon: r.studentId === studentId })),
    };
  }));
  return { kind: "HOME", nameAr: name, refreshSec: REFRESH_SEC, background: bg, serverNowMs: now.getTime(), build: BUILD, slides };
}

// ── وليّ الأمر ──
export interface HomeScreens {
  children: { studentId: string; name: string }[];
  tvs: { id: string; label: string; name: string; linkedAt: string; lastSeenAt: string | null }[];
}
export async function homeScreens(actor: Actor, db: PrismaClient = prisma): Promise<HomeScreens> {
  if (actor.impersonating) throw aerr("kidOwnAccountOnly");
  const links = await db.guardianLink.findMany({ where: { guardianId: actor.id, ...LINKED }, select: { studentId: true, student: { select: { user: { select: { nameAsInId: true } } } } } });
  const name = new Map(links.map((l) => [l.studentId, l.student.user.nameAsInId]));
  const tvs = await db.homeTv.findMany({ where: { guardianId: actor.id, studentId: { in: [...name.keys()] }, endedAt: null }, orderBy: { linkedAt: "desc" } });
  return {
    children: [...name].map(([studentId, n]) => ({ studentId, name: n })),
    tvs: tvs.map((x) => ({ id: x.id, label: x.label, name: name.get(x.studentId!)!, linkedAt: x.linkedAt!.toISOString(), lastSeenAt: x.lastSeenAt?.toISOString() ?? null })),
  };
}
export const homePreview = async (actor: Actor, studentId: unknown, db: PrismaClient = prisma, now: Date = new Date()) => homeData(await assertMyChild(actor, studentId, db), db, now);

/** يربط التلفاز الذي مُسح رمزه بشاشة الابن. الرمز لمرّةٍ واحدة وعشر دقائق. */
export async function linkTv(actor: Actor, b: { studentId?: unknown; pair?: unknown }, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  const studentId = await assertMyChild(actor, b.studentId, db);
  const { count } = typeof b.pair === "string"
    ? await db.homeTv.updateMany({ where: { pairHash: sha(b.pair), pairUntil: { gt: now }, linkedAt: null, endedAt: null }, data: { guardianId: actor.id, studentId, linkedAt: now } })
    : { count: 0 };
  if (!count) throw verr("tvCodeInvalid");
}
export async function unlinkTv(actor: Actor, id: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  if (actor.impersonating) throw aerr("kidOwnAccountOnly");
  const { count } = typeof id === "string" ? await db.homeTv.updateMany({ where: { id, guardianId: actor.id, endedAt: null }, data: { endedAt: now } }) : { count: 0 };
  if (!count) throw aerr("notAuthorized");
}

// ── التلفاز ──
/** رمز QR جديد: للتلفاز نفسه إن لم يُربط بعد، وإلّا لتلفازٍ جديد. */
export async function pairTv(current: string | null, label: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ token: string; pair: string; pairUntil: Date }> {
  const pair = secret(), pairUntil = new Date(now.getTime() + PAIR_MINUTES * 60_000);
  const data = { pairHash: sha(pair), pairUntil };
  if (current && (await db.homeTv.updateMany({ where: { tokenHash: sha(current), linkedAt: null, endedAt: null }, data })).count) return { token: current, pair, pairUntil };
  const token = secret();
  await db.homeTv.create({ data: { tokenHash: sha(token), label, ...data } });
  return { token, pair, pairUntil };
}

/** ما يعرضه التلفاز: "WAIT" لم يُربط، و"ENDED" فُكّ ربطه أو لم يعد الابن ابنَ وليّ الأمر. */
export async function tvData(token: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<"WAIT" | "ENDED" | Awaited<ReturnType<typeof homeData>>> {
  const tv = await db.homeTv.findUnique({ where: { tokenHash: sha(token) } });
  if (!tv || tv.endedAt) return "ENDED";
  if (!tv.linkedAt) return "WAIT";
  if (!(await db.guardianLink.findFirst({ where: { guardianId: tv.guardianId!, studentId: tv.studentId!, ...LINKED }, select: { id: true } }))) return "ENDED";
  await db.homeTv.update({ where: { id: tv.id }, data: { lastSeenAt: now } });
  return homeData(tv.studentId!, db, now);
}
