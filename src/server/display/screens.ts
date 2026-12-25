import { createHash, randomBytes } from "node:crypto";

import { DisplayScreenKind, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { emitEvent } from "@/server/events";
import { verr } from "@/server/errors";
import { assertDisplayAdmin } from "./guard";
import { decryptDisplayToken, displayTokenKeyAvailable, encryptDisplayToken } from "./token-crypto";

// ═══════════════ شاشة المسجد ورابطها (DISPLAY_SCREEN_RULES §١٢) ═══════════════
// رابطٌ واحدٌ ثابت: يُنشأ عند أوّل نسخ، ثمّ يبقى نفسه. يُحفظ sha256 للتحقّق، ونسخةٌ مشفَّرة للنسخ.
// الشاشات المحذوفة سابقاً لا تُمسّ ولا تُستعاد.

export const MOSQUE_NAME = "مسجد البراك";
const hashToken = (token: string): string => createHash("sha256").update(token.trim()).digest("hex");

/** رمز رابط شاشة المسجد: نفسه في كلّ مرّة. للمدير وحده. */
export async function mosqueToken(actorUserId: string, db: PrismaClient = prisma): Promise<string> {
  await assertDisplayAdmin(actorUserId, db);
  if (!displayTokenKeyAvailable()) throw verr("displayLinkKeyMissing"); // بلا مفتاحٍ لا يُنسخ الرابط ثانيةً، فلا يكون ثابتاً
  return db.$transaction(async (tx) => {
    // ضغطتان معاً لا تُنشئان رابطين.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('display-mosque'))`;
    const screens = await tx.displayScreen.findMany({ where: { kind: DisplayScreenKind.MOSQUE, active: true, deletedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true } });
    const live = await tx.displayScreenToken.findFirst({ where: { screenId: { in: screens.map((s) => s.id) }, revokedAt: null, tokenEnc: { not: null } }, orderBy: { createdAt: "asc" }, select: { tokenEnc: true } });
    if (live) return decryptDisplayToken(live.tokenEnc!);
    let screenId = screens[0]?.id;
    if (!screenId) {
      screenId = (await tx.displayScreen.create({ data: { kind: DisplayScreenKind.MOSQUE, nameAr: MOSQUE_NAME }, select: { id: true } })).id;
      await emitEvent(tx, { type: "DISPLAY_SCREEN_CREATED", subjectType: "DisplayScreen", subjectId: screenId, actorId: actorUserId, payload: { kind: DisplayScreenKind.MOSQUE } });
    }
    const token = randomBytes(24).toString("base64url");
    await tx.displayScreenToken.create({ data: { screenId, tokenHash: hashToken(token), tokenEnc: encryptDisplayToken(token) } });
    await emitEvent(tx, { type: "DISPLAY_TOKEN_ISSUED", subjectType: "DisplayScreen", subjectId: screenId, actorId: actorUserId, payload: {} });
    return token;
  });
}

/** أهو رابط شاشة المسجد؟ الملغى والمحذوفة شاشته، وروابط البيت القديمة (صارت لوليّ الأمر وحده): لا. */
export async function isMosqueToken(token: string, db: PrismaClient = prisma): Promise<boolean> {
  const row = await db.displayScreenToken.findUnique({ where: { tokenHash: hashToken(token) }, select: { revokedAt: true, screenId: true } });
  if (!row || row.revokedAt) return false;
  return !!(await db.displayScreen.findFirst({ where: { id: row.screenId, kind: DisplayScreenKind.MOSQUE, active: true, deletedAt: null }, select: { id: true } }));
}
