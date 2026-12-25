import { DisplayScreenKind, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { buildTimeline, previewTimeline, type PreviewWhat, type TvSegment } from "./auto";
import { hijriAdjust } from "./library";
import { withinRateLimit } from "./rate-limit";
import { BUILD, background } from "./render";
import { MOSQUE_NAME, isMosqueToken } from "./screens";

// ═══════════════ شاشة المسجد: القراءة العامّة بالرمز ═══════════════
// للعرض فقط: لا تكشف أيّ معرّفٍ داخليّ ولا بيانةً غير معروضة. أسماءُ عرضٍ (الأوّل+الأب+العائلة)،
// ونقاطٌ، وأوسمةُ الخمسة الأوائل. شاشة البيت منفصلةٌ تماماً: home.ts.

export type PublicResult = { ok: true; data: unknown } | { ok: false; status: 404 | 429 };

/** يحجب غير الموجود/الملغى (404) ويحدّ المعدّل (429). */
export async function getPublicScreen(token: string, ip: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<PublicResult> {
  if (!(await isMosqueToken(token, db))) return { ok: false, status: 404 };
  if (!(await withinRateLimit(token, ip, db, now))) return { ok: false, status: 429 };
  return { ok: true, data: await mosqueData(await buildTimeline(db, now), db, now) };
}

async function mosqueData(t: { segments: TvSegment[]; shows: Partial<Record<string, unknown[]>> }, db: PrismaClient, now: Date) {
  const cur = t.segments[0]!;
  return {
    kind: "MOSQUE", nameAr: MOSQUE_NAME, refreshSec: 180, background: await background(DisplayScreenKind.MOSQUE, db), serverNowMs: now.getTime(), build: BUILD, hijriAdjust: await hijriAdjust(db), ...t,
    // المعروض الآن شرائحَ بالصيغة السابقة: لشاشةٍ مفتوحةٍ على الصفحة القديمة حتى تُحدَّث.
    slides: cur.show ? t.shows[cur.show] : cur.plan!.images.map((i) => ({ type: "image", imageUrl: i.url, durationSec: i.durationSec ?? cur.plan!.durationSec })),
  };
}

/** استعراض المدير لإحدى الشاشات الأربع كما ستظهر. الصلاحية على المستدعي. */
export const getPreview = async (what: PreviewWhat, db: PrismaClient = prisma, now: Date = new Date()) => mosqueData(await previewTimeline(what, db, now), db, now);
