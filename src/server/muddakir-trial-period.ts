/**
 * مدّة الفترة التجريبية (MUDDAKIR_RULES §٢٠): بدؤها وإنهاؤها ومن فيها الآن. منفصلةٌ عن muddakir-trial.ts
 * لتستدعيها وحداتٌ صغيرة (ملفّ الحافظ، والترتيب) بلا دور.
 */
import type { Prisma, PrismaClient } from "@prisma/client";

import { makkahDayDate } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import { getProgramSetting } from "./settings";

type Db = PrismaClient | Prisma.TransactionClient;

export const TRIAL_DAYS_KEY = "trialDays";
export const TRIAL_DAYS = { min: 14, max: 90, fallback: 28 }; // أربعة أسابيع ما لم تضبطها الإدارة
export const dayAt = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

export async function trialDays(programId: string, db: Db = prisma): Promise<number> {
  const v = await getProgramSetting(programId, TRIAL_DAYS_KEY, db as PrismaClient);
  return typeof v === "number" && Number.isInteger(v) && v >= TRIAL_DAYS.min && v <= TRIAL_DAYS.max ? v : TRIAL_DAYS.fallback;
}

/** محادثة المستجدّ ورفيقه. تبديل الرفيق محادثةٌ جديدة، فلا يقرأ الجديد ما قبله. */
export const chatId = (trialId: string, companionId: string): string => `start-${trialId}-${companionId}`;

/** تبدأ من يومها. ومن له فترةٌ سابقة لا تتكرّر له من نفسها. */
export async function startTrial(db: Db, studentId: string, programId: string, now: Date = new Date()): Promise<void> {
  if (await db.muddakirTrial.findUnique({ where: { studentId }, select: { id: true } })) return;
  const startsOn = dayAt(makkahDayDate(now));
  await db.muddakirTrial.create({ data: { studentId, startsOn, endsOn: new Date(startsOn.getTime() + ((await trialDays(programId, db)) - 1) * 86_400_000) } });
}

/** ينهيها المدير، أو يكون الملحَق حافظاً قديماً. بلا شهادة. */
export async function endTrial(studentId: string, actorId: string, db: Db = prisma, now: Date = new Date()): Promise<void> {
  await db.muddakirTrial.updateMany({ where: { studentId, endedAt: null, endsOn: { gte: dayAt(makkahDayDate(now)) } }, data: { endedAt: now, endedBy: actorId } });
}

/** السارية اليوم بمكّة. */
export const liveTrial = (now: Date = new Date()): Prisma.MuddakirTrialWhereInput => {
  const today = dayAt(makkahDayDate(now));
  return { endedAt: null, startsOn: { lte: today }, endsOn: { gte: today } };
};

export async function inTrialIds(db: Db = prisma, now: Date = new Date()): Promise<Set<string>> {
  return new Set((await db.muddakirTrial.findMany({ where: liveTrial(now), select: { studentId: true } })).map((t) => t.studentId));
}
