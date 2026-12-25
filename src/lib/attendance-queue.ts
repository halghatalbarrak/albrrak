// رصدٌ لم يصل الخادم (انقطاع الشبكة): يبقى في الجهاز ويُرسَل عند عودتها (docs/ATTENDANCE_LOCK_RULES.md §٨).
// لكلّ (طالب، يوم) علامةٌ واحدة: الأحدث تغلب، وما حُفظ بعدها في الخادم يُسقطها فلا تمحوه.

export interface QueuedMark {
  circleId: string;
  studentId: string;
  date: string;
  status: string;
  /** رفضه الخادم لأنّ اليوم مقفل: يبقى إلى أن يُفتح. */
  locked?: boolean;
}

/** رصد حلقةٍ كاملةٍ من شاشة «الحضور» السابقة. exceptions وحدها: من حفظٍ أقدم بلا الحاضرين. */
export interface QueuedSession {
  circleId: string;
  date: string;
  marks?: { studentId: string; status: string }[];
  exceptions?: { studentId: string; status: string }[];
  locked?: boolean;
}

const MARKS_KEY = "albrrak.attendance.marks";
const SESSIONS_KEY = "albrrak.attendance.queue";

const same = (a: QueuedMark, b: Pick<QueuedMark, "studentId" | "date">): boolean => a.studentId === b.studentId && a.date === b.date;

export const withMark = (q: readonly QueuedMark[], m: QueuedMark): QueuedMark[] => [...q.filter((x) => !same(x, m)), m];
export const withoutMark = (q: readonly QueuedMark[], m: Pick<QueuedMark, "studentId" | "date">): QueuedMark[] => q.filter((x) => !same(x, m));

/** ما أشّره المعلّم ولم يصل الخادم يظهر في القائمة. والمرفوض لقفل اليوم لا يظهر، فهو لم يُقبل. */
export function overlayMarks<T extends { studentId: string; attendanceStatus: string | null }>(students: T[], q: readonly QueuedMark[], circleId: string, date: string): T[] {
  const waiting = new Map(q.filter((x) => x.circleId === circleId && x.date === date && !x.locked).map((x) => [x.studentId, x.status]));
  return waiting.size ? students.map((s) => (waiting.has(s.studentId) ? { ...s, attendanceStatus: waiting.get(s.studentId)! } : s)) : students;
}

function read<T>(key: string): T[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(key) ?? "[]"); return Array.isArray(v) ? (v as T[]) : []; } catch { return []; }
}
/** false: الجهاز يمنع التخزين، فلا يُقال للمعلّم «حُفظ». */
function write(key: string, q: unknown[]): boolean {
  try { localStorage.setItem(key, JSON.stringify(q)); return true; } catch { return false; }
}

export const readMarks = (): QueuedMark[] => read<QueuedMark>(MARKS_KEY);
export const writeMarks = (q: QueuedMark[]): boolean => write(MARKS_KEY, q);
export const readSessions = (): QueuedSession[] => read<QueuedSession>(SESSIONS_KEY);
export const writeSessions = (q: QueuedSession[]): boolean => write(SESSIONS_KEY, q);
