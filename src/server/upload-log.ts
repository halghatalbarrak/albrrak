/**
 * رفع المعلّمين: موعد الرفع (إعداد) ووقته الفعليّ لكلّ (حلقة، يوم).
 *
 * وقت الرفع من مصدرين حقيقيّين فقط، ولا يُخمَّن غيرهما:
 *   ١. اعتماد يوم الحلقة في الشاشة الموحّدة (حدث ATTENDANCE_DAY_APPROVED) — أوّل اعتماد.
 *   ٢. وقت رصد الحضور (العمود Attendance.uploadedAt) — وقت اكتمال الرصد أوّل مرّة.
 * والعمود يضيفه ترحيلٌ لم يُشغَّل بعد؛ فكلّ وصولٍ إليه هنا، ومحروسٌ بوجوده.
 */
import { studentIn } from "./admin-modes";
import { Role, type Prisma, type PrismaClient, type TimeSlot } from "@prisma/client";

import { makkahDayDate } from "@/lib/makkah-day";
import { uploadDeadline, uploadStatus, uploadTotals, type UploadStatus, type UploadTotals } from "@/lib/upload-status";
import { prisma } from "@/lib/prisma";
import { EV_APPROVED } from "./attendance-lock";
import { substituteUploads } from "./circle-substitute";
import { aerr, verr } from "./errors";
import { emitEvent } from "./events";

type Db = PrismaClient | Prisma.TransactionClient;

// ─────────── العمود Attendance.uploadedAt ───────────

let columnKnown = false;

async function hasUploadedAt(db: Db): Promise<boolean> {
  if (columnKnown) return true; // لا يُحذف عمودٌ في هذا المشروع؛ والغياب وحده يُعاد فحصه
  const rows = await db.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'Attendance' AND column_name = 'uploadedAt'`;
  columnKnown = (rows[0]?.n ?? 0) > 0;
  return columnKnown;
}

/** يحفظ وقت أوّل رصدٍ لسجلٍّ أُنشئ الآن. التعديل اللاحق لا يغيّره. */
export async function stampUploadedAt(db: Db, studentId: string, date: Date, now: Date = new Date()): Promise<void> {
  if (!(await hasUploadedAt(db))) return;
  await db.$executeRaw`
    UPDATE "Attendance" SET "uploadedAt" = ${now.toISOString()}::timestamp
    WHERE "studentId" = ${studentId} AND "date" = ${date.toISOString().slice(0, 10)}::date AND "uploadedAt" IS NULL`;
}

// ─────────── موعد الرفع ⚙ ───────────

const DEADLINE_KEY = "attendance.uploadDeadline";
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface UploadDeadlineSettings {
  /** كم دقيقةً بعد نهاية الحلقة. */
  delayMinutes: number;
  /** نهاية الحلقة لكلّ وقت. */
  slotEnds: Record<TimeSlot, string>;
  /** نهايةٌ خاصّة بحلقةٍ بعينها (تتقدّم على وقتها). */
  circleEnds: Record<string, string>;
}

export const DEFAULT_UPLOAD_DEADLINE: UploadDeadlineSettings = {
  delayMinutes: 60,
  slotEnds: { ASR: "17:30", MAGHRIB: "19:30", ISHA: "21:30" },
  circleEnds: {},
};

export async function getUploadDeadlineSettings(db: Db = prisma): Promise<UploadDeadlineSettings> {
  const row = await db.setting.findFirst({ where: { programId: null, key: DEADLINE_KEY }, select: { value: true } });
  const v = (row?.value ?? {}) as Partial<UploadDeadlineSettings>;
  return {
    delayMinutes: v.delayMinutes ?? DEFAULT_UPLOAD_DEADLINE.delayMinutes,
    slotEnds: { ...DEFAULT_UPLOAD_DEADLINE.slotEnds, ...v.slotEnds },
    circleEnds: v.circleEnds ?? {},
  };
}

/** يضبط موعد الرفع كلّه أو بعضه. circleEnds: قيمةٌ فارغة تُرجع الحلقة إلى وقتها. */
export async function setUploadDeadlineSettings(
  actorId: string,
  patch: { delayMinutes?: number; slotEnds?: Partial<Record<TimeSlot, string>>; circleEnds?: Record<string, string | null> },
  db: PrismaClient = prisma,
): Promise<UploadDeadlineSettings> {
  const actor = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (!actor?.roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER)) throw aerr("attendanceListForAdmin");

  const { delayMinutes } = patch;
  if (delayMinutes !== undefined && (!Number.isInteger(delayMinutes) || delayMinutes < 0 || delayMinutes > 1440)) {
    throw verr("fieldRequiredOrInvalid");
  }
  for (const [slot, t] of Object.entries(patch.slotEnds ?? {})) {
    if (!(slot in DEFAULT_UPLOAD_DEADLINE.slotEnds) || !HHMM.test(t)) throw verr("fieldRequiredOrInvalid");
  }
  for (const t of Object.values(patch.circleEnds ?? {})) if (t && !HHMM.test(t)) throw verr("fieldRequiredOrInvalid");

  return db.$transaction(async (tx) => {
    const cur = await getUploadDeadlineSettings(tx);
    const next: UploadDeadlineSettings = {
      delayMinutes: delayMinutes ?? cur.delayMinutes,
      slotEnds: { ...cur.slotEnds, ...patch.slotEnds },
      circleEnds: Object.fromEntries(
        Object.entries({ ...cur.circleEnds, ...patch.circleEnds }).filter((e): e is [string, string] => !!e[1]),
      ),
    };
    const value = next as unknown as Prisma.InputJsonValue;
    const row = await tx.setting.findFirst({ where: { programId: null, key: DEADLINE_KEY }, select: { id: true } });
    if (row) await tx.setting.update({ where: { id: row.id }, data: { value } });
    else await tx.setting.create({ data: { key: DEADLINE_KEY, value } });
    await emitEvent(tx, { type: "SETTING_CHANGED", subjectType: "AttendanceUpload", subjectId: DEADLINE_KEY, actorId, payload: { key: DEADLINE_KEY, value } });
    return next;
  });
}

// ─────────── جدول الرفع ───────────

export interface UploadCell { date: string; status: UploadStatus; uploadedAt: string | null; /** اسم البديل إن رُفع بالإنابة. */ onBehalf?: string }
export interface UploadRow extends UploadTotals {
  circleId: string;
  circleName: string;
  teacherName: string;
  timeSlot: TimeSlot;
  /** موعد رفع اليوم (ISO). */
  todayDeadline: string;
  cells: UploadCell[];
}

export interface UploadCircle { id: string; nameAr: string; teacherName: string; timeSlot: TimeSlot }

/** صفٌّ لكلّ حلقة وخانةٌ لكلّ يوم من `days` (أيّامٌ متتالية YYYY-MM-DD). */
export async function getUploadTable(
  circles: UploadCircle[],
  days: string[],
  now: Date = new Date(),
  db: PrismaClient = prisma,
): Promise<UploadRow[]> {
  if (!circles.length || !days.length) return [];
  const ids = circles.map((c) => c.id);
  const today = makkahDayDate(now);
  const from = new Date(`${days[0]}T00:00:00Z`);
  const to = new Date(`${days[days.length - 1]}T00:00:00Z`);

  const [settings, recorded, approvals, times, starts] = await Promise.all([
    getUploadDeadlineSettings(db),
    db.attendance.groupBy({ by: ["circleId", "date"], where: { student: studentIn("circles"), circleId: { in: ids }, date: { gte: from, lte: to } } }),
    db.event.findMany({
      where: { type: EV_APPROVED, subjectId: { in: ids.flatMap((id) => days.map((d) => `${id}:${d}`)) } },
      orderBy: { createdAt: "asc" },
      select: { subjectId: true, createdAt: true, actorId: true },
    }),
    hasUploadedAt(db).then((ok) =>
      ok
        ? db.$queryRaw<{ circleId: string; day: string; at: Date }[]>`
            SELECT "circleId", to_char("date", 'YYYY-MM-DD') AS day, max("uploadedAt") AS at
            FROM "Attendance"
            WHERE "date" BETWEEN ${days[0]}::date AND ${days[days.length - 1]}::date
              AND NOT EXISTS (SELECT 1 FROM "Enrollment" e JOIN "Program" p ON p."id" = e."programId"
                WHERE e."studentId" = "Attendance"."studentId" AND e."endedAt" IS NULL AND p."key" = 'MUDDAKIR')
            GROUP BY "circleId", "date" HAVING count(*) = count("uploadedAt")`
        : [],
    ),
    db.circleTeacher.groupBy({ by: ["circleId"], where: { circleId: { in: ids } }, _min: { startedAt: true } }),
  ]);

  const recordedSet = new Set(recorded.map((r) => `${r.circleId}:${r.date.toISOString().slice(0, 10)}`));
  const at = new Map<string, Date>(times.map((r) => [`${r.circleId}:${r.day}`, r.at]));
  // الاعتماد هو «الرفع» الصريح، فيتقدّم على وقت الرصد. والأوّل يغلب (الترتيب تصاعديّ).
  const approved = new Map<string, Date>();
  for (const e of approvals) if (!approved.has(e.subjectId)) approved.set(e.subjectId, e.createdAt);
  const approver = new Map<string, string | null>();
  for (const e of approvals) if (!approver.has(e.subjectId)) approver.set(e.subjectId, e.actorId);
  const onBehalf = await substituteUploads(ids, from, to, approver, db);
  const startOf = new Map(starts.map((s) => [s.circleId, s._min.startedAt]));

  return circles.map((c) => {
    const end = settings.circleEnds[c.id] ?? settings.slotEnds[c.timeSlot];
    const start = startOf.get(c.id);
    const startedOn = start ? makkahDayDate(start) : null;
    const cells = days.map((date): UploadCell => {
      const key = `${c.id}:${date}`;
      const when = approved.get(key) ?? at.get(key) ?? null;
      return {
        date,
        uploadedAt: when?.toISOString() ?? null,
        ...(onBehalf.has(key) ? { onBehalf: onBehalf.get(key) } : {}),
        status: uploadStatus({
          date, today, startedOn, uploadedAt: when?.getTime() ?? null, recorded: recordedSet.has(key),
          deadline: uploadDeadline(date, end, settings.delayMinutes),
        }),
      };
    });
    return {
      circleId: c.id, circleName: c.nameAr, teacherName: c.teacherName, timeSlot: c.timeSlot, cells,
      todayDeadline: new Date(uploadDeadline(today, end, settings.delayMinutes)).toISOString(),
      ...uploadTotals(cells.map((x) => x.status)),
    };
  });
}
