// مواضع التعثّر على المصحف: «خطأ» أو «تردّد» على كلمةٍ أو على آيةٍ كاملة. أنواعٌ ودوالّ نقيّة يشترك فيها الخادم والشاشة.

export const MARK_KINDS = ["ERROR", "HESITATION"] as const;
export type MarkKind = (typeof MARK_KINDS)[number];

/** موضعٌ على المصحف. word = 0 ⟵ الآية كلّها. */
export interface MushafPos { surah: number; ayah: number; word: number }
export interface MushafMarkAt extends MushafPos { kind: MarkKind }

export const posKey = (p: MushafPos): string => `${p.surah}:${p.ayah}:${p.word}`;

/** ضغطةٌ على موضع: النوع نفسه يزيل، والآخر يبدّل. يعيد القائمة الجديدة وما صار إليه الموضع. */
export function toggleMark(marks: readonly MushafMarkAt[], pos: MushafPos, kind: MarkKind): { marks: MushafMarkAt[]; now: MarkKind | null } {
  const was = marks.find((m) => posKey(m) === posKey(pos));
  const rest = marks.filter((m) => m !== was);
  if (was?.kind === kind) return { marks: rest, now: null };
  return { marks: [...rest, { surah: pos.surah, ayah: pos.ayah, word: pos.word, kind }], now: kind };
}

export interface AyahRange { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number }

export const inRange = (p: { surah: number; ayah: number }, r: AyahRange): boolean =>
  (p.surah > r.fromSurah || (p.surah === r.fromSurah && p.ayah >= r.fromAyah)) &&
  (p.surah < r.toSurah || (p.surah === r.toSurah && p.ayah <= r.toAyah));

/** موضعٌ متعثَّرٌ فيه من قبل، مجموعاً بتكراره. */
export interface PastSpot extends MushafPos {
  page: number;
  kind: MarkKind; // «خطأ» إن وقع فيه خطأٌ ولو مرّة
  times: number;
  last: string; // YYYY-MM-DD
  reviewed: string | null; // آخر مراجعةٍ بعد آخر تعثّر
}

/** علامةٌ سُجّلت في يوم التسميع نفسه. */
export interface TodayMark extends MushafMarkAt { source: string; refId: string | null }

/** موضعٌ منقولٌ نصّاً مع ضغطة المسمّع «2:255:3»، أو null. */
export function parsePos(text: string | null | undefined): MushafPos | null {
  const m = /^(\d{1,3}):(\d{1,3}):(\d{1,3})$/.exec(text ?? "");
  if (!m) return null;
  const [surah, ayah, word] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return { surah: surah!, ayah: ayah!, word: word! };
}
