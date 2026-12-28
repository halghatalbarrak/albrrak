import type { PrismaClient } from "@prisma/client";

import { normalizeSaudiPhone } from "@/lib/phone";
import { prisma } from "@/lib/prisma";
import { verr } from "./errors";
import { emitEvent } from "./events";

// رقم التواصل على صور النشر: يدخله المدير من الإعدادات. الفارغ: لا يظهر مربّعه.
const KEY = "contact.phone";

export async function readContact(db: PrismaClient = prisma): Promise<string | null> {
  const v = (await db.setting.findFirst({ where: { programId: null, key: KEY }, select: { value: true } }))?.value;
  return typeof v === "string" && v ? v : null;
}

export async function saveContact(actorId: string, raw: unknown, db: PrismaClient = prisma): Promise<string | null> {
  if (typeof raw !== "string") throw verr("fieldRequiredOrInvalid");
  const phone = raw.trim() ? normalizeSaudiPhone(raw) : "";
  if (raw.trim() && !/^\d{9,15}$/.test(phone)) throw verr("contactPhoneInvalid");
  await db.$transaction(async (tx) => {
    // programId فارغٌ لا يحرسه الفهرس الفريد، فالكتابة في قفلٍ واحد.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('contact-phone'))`;
    const row = await tx.setting.findFirst({ where: { programId: null, key: KEY }, select: { id: true } });
    if (row) await tx.setting.update({ where: { id: row.id }, data: { value: phone } });
    else await tx.setting.create({ data: { key: KEY, value: phone } });
    await emitEvent(tx, { type: "SETTING_CHANGED", subjectType: "Setting", subjectId: KEY, actorId, payload: { key: KEY, set: !!phone } });
  });
  return phone || null;
}
