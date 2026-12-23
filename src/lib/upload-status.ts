// حالة رفع يوم حلقةٍ واحد في جدول رفع المعلّمين — دوالّ نقيّة بلا قاعدة بيانات.
import { isCircleDay } from "./hijri-month";

export type UploadStatus =
  | "ok" //      رفع في وقته
  | "late" //    رفع بعد الموعد
  | "untimed" // رُفع، ولم يُحفظ وقت رفعه (أيّامٌ سبقت حفظ الوقت) — لا يُخمَّن
  | "miss" //    لم يرفع
  | "off" //     إجازة
  | "today" //   اليوم، ولم يُرفع بعد
  | "none"; //   يومٌ قادم، أو قبل بدء الحلقة

/** اللحظة (ملّي ثانية) لساعة حائطٍ بمكّة في يومٍ مدنيّ. لا توقيت صيفيّ في مكّة. */
export const makkahInstant = (iso: string, hhmm: string): number => Date.parse(`${iso}T${hhmm}:00+03:00`);

/** موعد الرفع = نهاية الحلقة + المهلة بالدقائق. */
export const uploadDeadline = (iso: string, circleEnd: string, delayMinutes: number): number =>
  makkahInstant(iso, circleEnd) + delayMinutes * 60_000;

export interface UploadDayInput {
  date: string;
  today: string;
  /** أوّل يومٍ للحلقة؛ ما قبله لا يُحسب على المعلّم. */
  startedOn: string | null;
  deadline: number;
  /** هل رُصد اليوم أصلاً؟ */
  recorded: boolean;
  /** لحظة الرفع، أو null إن لم تُحفظ. */
  uploadedAt: number | null;
}

export function uploadStatus(i: UploadDayInput): UploadStatus {
  if (i.uploadedAt !== null) return i.uploadedAt <= i.deadline ? "ok" : "late";
  if (i.recorded) return "untimed";
  if (i.date > i.today) return "none";
  if (i.startedOn && i.date < i.startedOn) return "none";
  if (!isCircleDay(i.date)) return "off";
  return i.date === i.today ? "today" : "miss";
}

export interface UploadTotals { uploaded: number; due: number; late: number; missed: number; pct: number | null }

/** الالتزام = ما رُفع ÷ ما كان مطلوباً. اليوم الجاري لا يُحسب حتّى يُرفع. */
export function uploadTotals(statuses: readonly UploadStatus[]): UploadTotals {
  const n = (...s: UploadStatus[]) => statuses.filter((x) => s.includes(x)).length;
  const uploaded = n("ok", "late", "untimed");
  const missed = n("miss");
  const due = uploaded + missed;
  return { uploaded, due, late: n("late"), missed, pct: due ? Math.round((uploaded / due) * 100) : null };
}
