import { type DisplayScreenKind, type PrismaClient } from "@prisma/client";

import { splitDisplayName } from "@/lib/display-name";
import { programName } from "@/i18n/ar/gamification";
import { listStudentBadges } from "@/server/gamification/badges";
import { rankProgram, type RankRow } from "./ranking";

// ما يشترك فيه عرض المسجد (auto.ts) والبيت (home.ts).

export const DEFAULT_SLIDE_SEC = 20;
// نسخة الموقع: إن تغيّرت أعادت الشاشة المفتوحة تحميل نفسها، فلا تبقى على صفحةٍ قديمة أشهراً.
export const BUILD = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 8);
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
