import { ProgramKey, type PrismaClient } from "@prisma/client";

import { makkahDayDate } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import { NEXT_QURAN_DAY } from "./muddakir-config";
import type { NoticeKind } from "./muddakir-notice";
import { pledgesStart } from "./muddakir-pledge";
import { meetingWeek, meetingDayOf } from "./muddakir-supervisor";
import { getProgramSetting } from "./settings";

// تذكير الحافظ داخل المنصّة: قبل اللقاء بيوم، وقبل برنامج الحصاد (أو يومه التعويضيّ) بثلاثة أيّامٍ ثمّ بيوم. لا مهمّةٌ
// دوريّة: يُنشأ حين يفتح المنصّة، وبمعرّفٍ من موعده فلا يتكرّر. وما فات موعده أو تغيّر يُطوى.

const shift = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);

export async function addReminders(userId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  const student = await db.student.findUnique({ where: { userId }, select: { id: true } });
  if (!student) return;
  const active = await db.enrollment.findFirst({ where: { studentId: student.id, endedAt: null, suspendedAt: null, program: { key: ProgramKey.MUDDAKIR } }, select: { programId: true } });
  if (!active?.programId || !(await pledgesStart(db))) return;
  const [meetingDay, next, owed] = await Promise.all([
    meetingDayOf(db, active.programId), getProgramSetting(active.programId, NEXT_QURAN_DAY, db),
    db.quranDaySuspension.findFirst({ where: { studentId: student.id, decision: "RESTORED", makeupDayId: null }, select: { makeupDate: true } }),
  ]);
  const today = makkahDayDate(now), tomorrow = shift(today, 1);
  const hasad = owed ? owed.makeupDate?.toISOString().slice(0, 10) : next;
  const left = typeof hasad === "string" ? Math.round((Date.parse(hasad) - Date.parse(today)) / 86_400_000) : 0;

  const wanted: { id: string; kind: NoticeKind; day: string }[] = [];
  const add = (kind: NoticeKind, day: string, stage: number) => wanted.push({ id: `${kind}:${day}:${stage}:${userId}`, kind, day });
  if (meetingWeek(new Date(`${tomorrow}T12:00:00Z`), meetingDay).weekEnd === tomorrow) add("MEETING_SOON", tomorrow, 1);
  if (left >= 1 && left <= 3) add("HASAD_SOON", hasad as string, left === 1 ? 1 : 3);

  await db.muddakirNotice.updateMany({ where: { userId, seenAt: null, kind: { in: ["MEETING_SOON", "HASAD_SOON"] }, id: { notIn: wanted.map((w) => w.id) } }, data: { seenAt: now } });
  if (wanted.length) await db.muddakirNotice.createMany({ data: wanted.map((w) => ({ id: w.id, userId, kind: w.kind, data: { day: w.day }, createdAt: now })), skipDuplicates: true });
}
