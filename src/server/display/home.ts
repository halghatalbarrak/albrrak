import { createHash, randomBytes } from "node:crypto";

import { type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { splitDisplayName } from "@/lib/display-name";
import type { HomeSon } from "@/lib/display-payload";
import type { Actor } from "@/server/auth";
import { getBalance } from "@/server/economy";
import { aerr, verr } from "@/server/errors";
import { listBadgeDefinitions, listStudentBadges } from "@/server/gamification/badges";
import { studentDayMarks } from "@/server/gamification/day-marks";
import { buildMotivations } from "@/server/gamification/motivation";
import { computeStreak } from "@/server/gamification/streak";
import { childrenOf, standings, type Ranks } from "@/server/family";
import type { RankRow } from "./ranking";
import { badgeMark, BUILD, DEFAULT_SLIDE_SEC, background } from "./render";

// ═══════════════ شاشة البيت (DISPLAY_SCREEN_RULES §١٣) ═══════════════
// لوليّ الأمر وحده، فيها أبناؤه متجاورين: يعاينها في حسابه، أو يربط بها تلفازه برمز QR. لا رابط لها ولا يراها المدير.
// التلفاز يحمل رمزه السرّيّ، ورمز QR غيرُه: من صوّره لا يفتح به الشاشة. والقاعدة تحفظ بصمتيهما وحدهما.

const HOME_TOP = 10, PAIR_MINUTES = 10, REFRESH_SEC = 60; // فكّ الربط يظهر على التلفاز خلال دقيقة
const sha = (x: string) => createHash("sha256").update(x).digest("hex");
const secret = () => randomBytes(24).toString("base64url");

// ── المعروض ──
/** الابن: نقاطه، وترتيبه في كلّ برنامجٍ له، والعشرة الأوائل معه. ومن كان خارجهم فصفّه وحده بلا جيرانه. */
async function sonColumns(child: { studentId: string; name: string }, ranks: Ranks, defs: Awaited<ReturnType<typeof listBadgeDefinitions>>, db: PrismaClient, now: Date): Promise<HomeSon[]> {
  const { studentId } = child;
  const [points, badges, marks, places] = await Promise.all([getBalance(studentId, db), listStudentBadges(studentId, db), studentDayMarks(studentId, db, now), standings(studentId, ranks, db)]);
  const streak = computeStreak(marks).current, next = defs.find((d) => !badges.some((b) => b.badgeDefId === d.id));
  const son = {
    name: splitDisplayName(child.name).first, points, streak, badges: badges.map(badgeMark), nextBadge: next ? { ...badgeMark(next), descAr: next.descAr } : null,
    motivation: buildMotivations({ streakCurrent: streak, doneToday: marks[marks.length - 1]?.status === "COMPLETE", nearestBadge: null, currentStation: null })[0]?.text ?? null,
  };
  const row = (r: RankRow, i: number) => ({ rank: i + 1, name: splitDisplayName(r.name).display, points: r.points, isSon: r.studentId === studentId });
  return places.length ? places.map(({ place, rows, rank }) => ({ ...son, place, rank, top: rows.slice(0, HOME_TOP).map(row), own: rank && rank > HOME_TOP ? row(rows[rank - 1]!, rank - 1) : null })) : [{ ...son, place: null, rank: null, top: [], own: null }];
}

/** أبناء وليّ الأمر كلّهم متجاورين، بلا معرّفات. ومن له برنامجان تتبدّل له الشاشة بينهما. */
export async function homeData(guardianId: string, db: PrismaClient = prisma, now: Date = new Date()) {
  const [children, bg, defs] = await Promise.all([childrenOf(guardianId, db), background(db), listBadgeDefinitions(db, { activeOnly: true })]);
  const ranks: Ranks = new Map(), sons = await Promise.all(children.map((c) => sonColumns(c, ranks, defs, db, now)));
  const slides = Array.from({ length: Math.max(0, ...sons.map((x) => x.length)) }, (_, i) => ({ type: "home", durationSec: DEFAULT_SLIDE_SEC, sons: sons.map((x) => x[Math.min(i, x.length - 1)]!) }));
  return { kind: "HOME", nameAr: "", refreshSec: REFRESH_SEC, background: bg, serverNowMs: now.getTime(), build: BUILD, slides };
}

// ── وليّ الأمر ──
export interface HomeScreens {
  children: { studentId: string; name: string }[];
  tvs: { id: string; label: string; linkedAt: string; lastSeenAt: string | null }[];
}
export async function homeScreens(actor: Actor, db: PrismaClient = prisma): Promise<HomeScreens> {
  if (actor.impersonating) throw aerr("kidOwnAccountOnly");
  const tvs = await db.homeTv.findMany({ where: { guardianId: actor.id, endedAt: null }, orderBy: { linkedAt: "desc" } });
  return { children: await childrenOf(actor.id, db), tvs: tvs.map((x) => ({ id: x.id, label: x.label, linkedAt: x.linkedAt!.toISOString(), lastSeenAt: x.lastSeenAt?.toISOString() ?? null })) };
}
/** أوّل أبنائه، ومن لا ابن له لا شاشة له ولو كان مديراً. */
async function firstChild(actor: Actor, db: PrismaClient): Promise<string> {
  if (actor.impersonating) throw aerr("kidOwnAccountOnly");
  const [first] = await childrenOf(actor.id, db);
  if (!first) throw aerr("notAuthorized");
  return first.studentId;
}
export async function homePreview(actor: Actor, db: PrismaClient = prisma, now: Date = new Date()) {
  await firstChild(actor, db);
  return homeData(actor.id, db, now);
}

/** يربط التلفاز الذي مُسح رمزه بشاشة أبنائه. الرمز لمرّةٍ واحدة وعشر دقائق. */
export async function linkTv(actor: Actor, b: { pair?: unknown }, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  const studentId = await firstChild(actor, db);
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

/** ما يعرضه التلفاز: "WAIT" لم يُربط، و"ENDED" فُكّ ربطه أو لم يبقَ لوليّ الأمر ابن. */
export async function tvData(token: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<"WAIT" | "ENDED" | Awaited<ReturnType<typeof homeData>>> {
  const tv = await db.homeTv.findUnique({ where: { tokenHash: sha(token) } });
  if (!tv || tv.endedAt) return "ENDED";
  if (!tv.linkedAt) return "WAIT";
  const data = await homeData(tv.guardianId!, db, now);
  if (!data.slides.length) return "ENDED";
  await db.homeTv.update({ where: { id: tv.id }, data: { lastSeenAt: now } });
  return data;
}
