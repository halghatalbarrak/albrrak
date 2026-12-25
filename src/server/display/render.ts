import { DisplayScreenKind, type PrismaClient } from "@prisma/client";

import { splitDisplayName } from "@/lib/display-name";
import { programName } from "@/i18n/ar/gamification";
import { listStudentBadges } from "@/server/gamification/badges";
import { earners, rankProgram, type RankRow } from "./ranking";

// ما يشترك فيه عرض المسجد (auto.ts) والبيت (home.ts).

export const DEFAULT_SLIDE_SEC = 20;
// نسخة الموقع: إن تغيّرت أعادت الشاشة المفتوحة تحميل نفسها، فلا تبقى على صفحةٍ قديمة أشهراً.
export const BUILD = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 8);
const TOP_WITH_BADGES = 5; // المسجد: الأوسمة بجانب الخمسة الأوائل فقط

interface PublicRankItem { rank: number; name: string; circle: string | null; points: number; badges: string[] }

async function badgeEmojis(studentId: string, db: PrismaClient): Promise<string[]> {
  return (await listStudentBadges(studentId, db)).map((b) => b.emoji ?? "🏅");
}

async function rankItems(rows: RankRow[], db: PrismaClient, withBadgesTop: number): Promise<PublicRankItem[]> {
  const out: PublicRankItem[] = [];
  for (let i = 0; i < rows.length; i++) {
    out.push({ rank: i + 1, name: splitDisplayName(rows[i].name).display, circle: rows[i].circle, points: rows[i].points, badges: i < withBadgesTop ? await badgeEmojis(rows[i].studentId, db) : [] });
  }
  return out;
}

export async function background(db: PrismaClient) {
  const bg = await db.displayBackground.findFirst({ where: { screenKind: DisplayScreenKind.HOME, active: true }, orderBy: { createdAt: "desc" }, select: { assetUrl: true, assetType: true } });
  return bg ? { url: bg.assetUrl, type: bg.assetType } : null;
}

/** شريحة ترتيب برنامجٍ بكلّ من له نقاط: المنصّة، وتتبدّل صفحات البقيّة في الشاشة نفسها. فارغةٌ إن لم يكن لأحدٍ نقاط. */
export async function rankingSlides(title: string, rows: RankRow[], db: PrismaClient): Promise<unknown[]> {
  if (!rows.length) return [];
  return [{ type: "program", programNameAr: title, durationSec: DEFAULT_SLIDE_SEC, ranking: await rankItems(rows, db, TOP_WITH_BADGES) }];
}

/** شريحة ترتيب برنامج. */
export async function programRankingSlides(programId: string, db: PrismaClient): Promise<unknown[]> {
  const prog = await db.program.findUnique({ where: { id: programId }, select: { key: true } });
  return prog ? rankingSlides(programName(prog.key), earners(await rankProgram(programId, db)), db) : [];
}
