// «اليوم القرآنيّ»: طيّ ضغطات المسمّع إلى حال كلّ حزب. نقيّ، يستعمله الخادم والشاشة معاً، فلا تختلف
// النتيجة بينهما. العدّ لا يتأثّر بترتيب الوصول: ما تأخّر بانقطاع الشبكة يُحسب كأنّه وصل في وقته.

export const MAX_ERRORS = 4;
export const MAX_DOUBTS = 6;
/** مهلة الاستدراك بعد الشكّ. */
export const DOUBT_SECONDS = 10;

/** ما يُتراجع عنه: خطأ، أو شكّ (بما آل إليه)، أو إتمام الحزب. */
export const MARKS = ["ERROR", "DOUBT", "DONE"] as const;
export const QURAN_DAY_TYPES = [...MARKS, "RECOVERED", "MISSED", "UNDO", "NOTE"] as const;
export type QuranDayType = (typeof QURAN_DAY_TYPES)[number];

export interface HizbEvent { id: string; hizb: number; type: QuranDayType; targetId: string | null; text: string | null }
export type HizbStatus = "new" | "active" | "stopped" | "done";
export interface HizbState {
  errors: number; doubts: number; status: HizbStatus; note: string;
  /** أنهاه المسمّع، ولو بعد أن توقّف. به وحده يُعدّ مسموعاً في التقييم. */
  finished: boolean;
  /** شكٌّ لم يُحسم بعد: لا يُعدّ خطأً ولا شكّاً حتّى يُحسم. */
  pending: string | null;
}

const isMark = (t: QuranDayType) => (MARKS as readonly string[]).includes(t);

/** العلامات القائمة (بلا ما تُراجع عنه)، بترتيبها. */
export function liveMarks<T extends HizbEvent>(events: readonly T[]): T[] {
  const undone = new Set(events.filter((e) => e.type === "UNDO").map((e) => e.targetId));
  return events.filter((e) => isMark(e.type) && !undone.has(e.id));
}

/** حال حزبٍ واحد من أحداثه. استدرك = شكّ، ولم يستدرك = خطأ فقط. */
export function foldHizb(events: readonly HizbEvent[]): HizbState {
  const outcome = new Map<string, QuranDayType>();
  let note = "";
  for (const e of events) {
    if (e.type === "NOTE") note = e.text ?? "";
    if ((e.type === "RECOVERED" || e.type === "MISSED") && e.targetId && !outcome.has(e.targetId)) outcome.set(e.targetId, e.type);
  }
  const marks = liveMarks(events);
  const doubtsAs = (o?: QuranDayType) => marks.filter((e) => e.type === "DOUBT" && outcome.get(e.id) === o);
  const errors = marks.filter((e) => e.type === "ERROR").length + doubtsAs("MISSED").length;
  const doubts = doubtsAs("RECOVERED").length;
  const status = errors >= MAX_ERRORS || doubts >= MAX_DOUBTS ? "stopped" : marks.some((e) => e.type === "DONE") ? "done" : marks.length ? "active" : "new";
  return { errors, doubts, status, note, finished: marks.some((e) => e.type === "DONE"), pending: doubtsAs(undefined).at(-1)?.id ?? null };
}

export const isClosed = (s: HizbStatus): boolean => s === "stopped" || s === "done";
