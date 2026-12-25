import { createHash, randomBytes } from "node:crypto";

import { DisplayScreenKind, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { emitEvent } from "@/server/events";
import { verr } from "@/server/errors";
import { type PrayerAdjust } from "@/lib/display-schedule";
import { decryptDisplayToken, displayTokenKeyAvailable, encryptDisplayToken } from "./token-crypto";

// ═══════════════ الشاشات ورموزها (ش١) ═══════════════
//
// الرمز سرّيٌّ دائم، يُلغى يدويّاً فقط. يُخزَّن sha256(token) وحده — لا نصّ صريح. يظهر الرابط الكامل
// للمدير مرّةً واحدة عند الإنشاء/التجديد. append-only: التجديد يُلغي الحاليّ ويُنشئ جديداً (لا حذف).

const hashToken = (token: string): string => createHash("sha256").update(token.trim()).digest("hex");
const newToken = (): string => randomBytes(24).toString("base64url"); // ٣٢ محرفاً معتِّماً، لا معرّفَ داخليّ

export async function createScreen(args: { kind: DisplayScreenKind; nameAr: string; studentId?: string | null; refreshSec?: number }, db: PrismaClient = prisma): Promise<{ id: string }> {
  const nameAr = args.nameAr?.trim();
  if (!nameAr) throw verr("displayScreenNameRequired");
  if (args.kind === DisplayScreenKind.HOME && !args.studentId) throw verr("displayHomeNeedsSon");
  if (args.kind === DisplayScreenKind.MOSQUE && args.studentId) throw verr("displayMosqueNoSon");
  const s = await db.displayScreen.create({
    data: { kind: args.kind, nameAr, studentId: args.studentId ?? null, ...(args.refreshSec ? { refreshSec: args.refreshSec } : {}) },
    select: { id: true },
  });
  await emitEvent(db, { type: "DISPLAY_SCREEN_CREATED", subjectType: "DisplayScreen", subjectId: s.id, payload: { kind: args.kind } });
  return s;
}

/** يُصدر رمزاً جديداً (يُلغي الحاليّ). يعيد النصّ الصريح **مرّةً واحدة** — لا يُخزَّن ولا يُسترجَع. */
export async function issueToken(screenId: string, db: PrismaClient = prisma): Promise<{ token: string }> {
  const screen = await db.displayScreen.findUnique({ where: { id: screenId }, select: { id: true } });
  if (!screen) throw verr("displayScreenNotFound");
  const token = newToken();
  // §٩: نحفظ نسخةً مشفَّرة للنسخ إن توفّر المفتاح؛ وإلّا يبقى tokenEnc=null (يُجدَّد لاحقاً لتفعيل النسخ).
  const tokenEnc = displayTokenKeyAvailable() ? encryptDisplayToken(token) : null;
  await db.$transaction(async (tx) => {
    await tx.displayScreenToken.updateMany({ where: { screenId, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.displayScreenToken.create({ data: { screenId, tokenHash: hashToken(token), tokenEnc } });
    await emitEvent(tx, { type: "DISPLAY_TOKEN_ISSUED", subjectType: "DisplayScreen", subjectId: screenId, payload: {} });
  });
  return { token };
}

export type RevealResult = { ok: true; token: string } | { ok: false; reason: "none" | "legacy" | "keyMissing" };

/**
 * يسترجع الرمز الصريح للرابط الفعّال (§٩) من نسخته المشفَّرة — للنسخ.
 * none: لا رمزٌ فعّال. legacy: رمزٌ قديمٌ بلا نسخةٍ مشفَّرة (يُجدَّد). keyMissing: المفتاح غير مضبوط.
 * الصلاحية تُفرَض في الطبقة الأعلى (revealScreenToken في admin.ts). لا يُفكّ هنا إلّا لمن مرّ بذلك الحارس.
 */
export async function revealActiveToken(screenId: string, db: PrismaClient = prisma): Promise<RevealResult> {
  const row = await db.displayScreenToken.findFirst({ where: { screenId, revokedAt: null }, orderBy: { createdAt: "desc" }, select: { tokenEnc: true } });
  if (!row) return { ok: false, reason: "none" };
  if (!row.tokenEnc) return { ok: false, reason: "legacy" };
  if (!displayTokenKeyAvailable()) return { ok: false, reason: "keyMissing" };
  return { ok: true, token: decryptDisplayToken(row.tokenEnc) };
}

/** يُلغي الرمز الفعّال للشاشة (لا حذف). */
export async function revokeToken(screenId: string, db: PrismaClient = prisma): Promise<{ revoked: number }> {
  const r = await db.displayScreenToken.updateMany({ where: { screenId, revokedAt: null }, data: { revokedAt: new Date() } });
  if (r.count) await emitEvent(db, { type: "DISPLAY_TOKEN_REVOKED", subjectType: "DisplayScreen", subjectId: screenId, payload: {} });
  return { revoked: r.count };
}

export interface ResolvedScreen { id: string; kind: DisplayScreenKind; nameAr: string; studentId: string | null; refreshSec: number; adjust: PrayerAdjust }

/** يحلّ الشاشة من رمزها الصريح (بمقارنة sha256). null إن لم يوجد رمزٌ فعّالٌ مطابق أو الشاشة معطّلة. */
export async function resolveScreenByToken(token: string, db: PrismaClient = prisma): Promise<ResolvedScreen | null> {
  const t = token?.trim();
  if (!t) return null;
  const row = await db.displayScreenToken.findUnique({ where: { tokenHash: hashToken(t) }, select: { revokedAt: true, screenId: true } });
  if (!row || row.revokedAt) return null;
  const screen = await db.displayScreen.findUnique({ where: { id: row.screenId }, select: { id: true, kind: true, nameAr: true, studentId: true, refreshSec: true, active: true, deletedAt: true, adjFajr: true, adjDhuhr: true, adjAsr: true, adjMaghrib: true, adjIsha: true } });
  if (!screen || !screen.active || screen.deletedAt) return null;
  return { id: screen.id, kind: screen.kind, nameAr: screen.nameAr, studentId: screen.studentId, refreshSec: screen.refreshSec, adjust: { FAJR: screen.adjFajr, DHUHR: screen.adjDhuhr, ASR: screen.adjAsr, MAGHRIB: screen.adjMaghrib, ISHA: screen.adjIsha } };
}

/** يقرأ تعديل مواقيت الصلاة لشاشة (دقائق لكل صلاة). الافتراضيّ أصفار إن لم توجد. */
export async function screenPrayerAdjust(screenId: string, db: PrismaClient = prisma): Promise<PrayerAdjust> {
  const s = await db.displayScreen.findUnique({ where: { id: screenId }, select: { adjFajr: true, adjDhuhr: true, adjAsr: true, adjMaghrib: true, adjIsha: true } });
  return { FAJR: s?.adjFajr ?? 0, DHUHR: s?.adjDhuhr ?? 0, ASR: s?.adjAsr ?? 0, MAGHRIB: s?.adjMaghrib ?? 0, ISHA: s?.adjIsha ?? 0 };
}

/** حالة نسخ رابط الشاشة (§٩): جاهز، أو قديمٌ يُجدَّد، أو المفتاح غائب، أو لا رابط. */
export type CopyStatus = "ready" | "legacy" | "keyMissing" | "none";
export interface ScreenRow { id: string; kind: DisplayScreenKind; nameAr: string; studentId: string | null; active: boolean; hasActiveToken: boolean; copy: CopyStatus }

export async function softDeleteScreen(actorId: string, screenId: string, db: PrismaClient = prisma): Promise<void> {
  const screen = await db.displayScreen.findUnique({ where: { id: screenId }, select: { id: true, nameAr: true, deletedAt: true } });
  if (!screen) throw verr("displayScreenNotFound");
  if (screen.deletedAt) throw verr("displayScreenAlreadyDeleted");
  const now = new Date();
  await db.$transaction([
    db.displayScreen.update({ where: { id: screenId }, data: { deletedAt: now, deletedById: actorId } }),
    db.auditLog.create({ data: { action: "DELETE", entity: "DisplayScreen", entityId: screenId, actorId, label: screen.nameAr } }),
  ]);
}

/** كم شاشةً في سلّة المحذوفات (لتنبيه من لا يجد شاشته). */
export const countDeletedScreens = (db: PrismaClient = prisma): Promise<number> => db.displayScreen.count({ where: { deletedAt: { not: null } } });

/** قائمة الشاشات للمدير (بلا كشف الرمز — نعرض فقط ألهُ رمزٌ فعّال وحالة النسخ). */
export async function listScreens(db: PrismaClient = prisma): Promise<ScreenRow[]> {
  const screens = await db.displayScreen.findMany({ where: { deletedAt: null }, orderBy: { createdAt: "desc" } });
  const active = await db.displayScreenToken.findMany({ where: { revokedAt: null }, select: { screenId: true, tokenEnc: true } });
  const encByScreen = new Map(active.map((a) => [a.screenId, a.tokenEnc]));
  const keyOk = displayTokenKeyAvailable();
  return screens.map((s) => {
    const has = encByScreen.has(s.id);
    const enc = encByScreen.get(s.id) ?? null;
    const copy: CopyStatus = !has ? "none" : !enc ? "legacy" : !keyOk ? "keyMissing" : "ready";
    return { id: s.id, kind: s.kind, nameAr: s.nameAr, studentId: s.studentId, active: s.active, hasActiveToken: has, copy };
  });
}
