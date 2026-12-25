import { type DisplayScreenKind, DisplaySlideKind, type DisplaySlide, type PrismaClient } from "@prisma/client";

import { splitDisplayName } from "@/lib/display-name";
import { programName } from "@/i18n/ar/gamification";
import { listStudentBadges } from "@/server/gamification/badges";
import { rankByCircles, rankProgram, type RankRow } from "./ranking";

// بناء شرائح الشاشة من صفوفها — يشترك فيه عرض البيت (public.ts) والجدول التلقائيّ للمسجد (auto.ts).

export const DEFAULT_SLIDE_SEC = 20;
export const TOP_WITH_BADGES = 5; // المسجد: الأوسمة بجانب الخمسة الأوائل فقط

interface PublicRankItem { rank: number; name: string; points: number; badges: string[] }

async function badgeEmojis(studentId: string, db: PrismaClient): Promise<string[]> {
  return (await listStudentBadges(studentId, db)).map((b) => b.emoji ?? "🏅");
}

export async function rankItems(rows: RankRow[], db: PrismaClient, withBadgesTop: number): Promise<PublicRankItem[]> {
  const out: PublicRankItem[] = [];
  for (let i = 0; i < rows.length; i++) {
    out.push({ rank: i + 1, name: splitDisplayName(rows[i].name).display, points: rows[i].points, badges: i < withBadgesTop ? await badgeEmojis(rows[i].studentId, db) : [] });
  }
  return out;
}

export async function background(kind: DisplayScreenKind, db: PrismaClient) {
  const bg = await db.displayBackground.findFirst({ where: { screenKind: kind, active: true }, orderBy: { createdAt: "desc" }, select: { assetUrl: true, assetType: true } });
  return bg ? { url: bg.assetUrl, type: bg.assetType } : null;
}

/** شريحة ترتيب برنامج (المسجد/المحتوى المجدوَل). null إن غاب البرنامج. */
export async function programRankingSlide(programId: string, db: PrismaClient, durationSec = DEFAULT_SLIDE_SEC): Promise<unknown | null> {
  const prog = await db.program.findUnique({ where: { id: programId }, select: { key: true } });
  if (!prog) return null;
  return { type: "program", programNameAr: programName(prog.key), durationSec, ranking: await rankItems(await rankProgram(programId, db), db, TOP_WITH_BADGES) };
}

/** يحوّل صفّ DisplaySlide إلى شريحة عرض (برنامج⟵ترتيب، صورة⟵صورة، مجموعة⟵ترتيب مخصَّص). null إن ناقص. */
export async function renderDisplaySlide(s: DisplaySlide, db: PrismaClient): Promise<unknown | null> {
  if (s.kind === DisplaySlideKind.IMAGE && s.imageUrl) return { type: "image", imageUrl: s.imageUrl, durationSec: s.durationSec };
  if (s.kind === DisplaySlideKind.PROGRAM && s.programId) return programRankingSlide(s.programId, db, s.durationSec);
  if (s.kind === DisplaySlideKind.GROUP && s.groupId) return groupRankingSlide(s.groupId, db, s.durationSec);
  return null;
}

/** شريحة ترتيب مجموعة حلقات (ج-١٤). null إن الطلاب أقلّ من minStudents أو المجموعة محذوفة. */
export async function groupRankingSlide(groupId: string, db: PrismaClient, durationSec = DEFAULT_SLIDE_SEC): Promise<unknown | null> {
  const g = await db.displayGroup.findFirst({ where: { id: groupId, deletedAt: null }, select: { nameAr: true, circleIds: true, minStudents: true } });
  if (!g || g.circleIds.length === 0) return null;
  const rows = await rankByCircles(g.circleIds, db);
  if (rows.length < g.minStudents) return null;
  return { type: "program", programNameAr: g.nameAr, durationSec, ranking: await rankItems(rows, db, TOP_WITH_BADGES) };
}

