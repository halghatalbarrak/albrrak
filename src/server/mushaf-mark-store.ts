import type { Prisma, PrismaClient } from "@prisma/client";

import { inRange, MARK_KINDS, posKey, type MarkKind, type MushafMarkAt, type MushafPos } from "@/lib/mushaf/marks";
import { pageOf } from "@/lib/mushaf/pages";
import { verr } from "./errors";
import { SURAH_AYAH_COUNTS } from "./quran-ordinal";

// كتابة علامات المصحف. بلا صلاحيّات: تُستدعى من داخل عمليّةٍ تحقّقت منها (التسميع، والحصاد، والسرد، واليوم القرآنيّ).

type Db = PrismaClient | Prisma.TransactionClient;
export const MARK_SOURCES = ["HIFZ", "TARSEEKH", "MURAJAAH", "HASAD", "MUDDAKIR", "EXAMINER", "QURAN_DAY"] as const;
export type MarkSource = (typeof MARK_SOURCES)[number];

const WORDS_MAX = 130; // أطول آيةٍ (2:282) 128 كلمة
export const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

export const validPos = (p: MushafPos): boolean =>
  [p.surah, p.ayah, p.word].every(Number.isInteger) && p.surah >= 1 && p.surah <= 114
  && p.ayah >= 1 && p.ayah <= SURAH_AYAH_COUNTS[p.surah]! && p.word >= 0 && p.word <= WORDS_MAX;

/** يتحقّق من الموضع القادم من الشاشة. */
export function readPos(raw: unknown): MushafPos {
  const p = (raw ?? {}) as Partial<MushafPos>;
  const pos = { surah: p.surah!, ayah: p.ayah!, word: p.word ?? 0 };
  if (!validPos(pos)) throw verr("invalidPosition");
  return pos;
}

/** قائمة علاماتٍ مع طلبٍ أكبر (الحصاد والسرد). ما لا يصلح منها يُرفض. */
export function readMarks(raw: unknown): MushafMarkAt[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 500) throw verr("invalidPosition");
  return raw.map((m) => {
    const kind = (m as { kind?: unknown } | null)?.kind;
    if (!(MARK_KINDS as readonly unknown[]).includes(kind)) throw verr("invalidPosition");
    return { ...readPos(m), kind: kind as MarkKind };
  });
}

export async function addMarks(tx: Db, a: { studentId: string; source: MarkSource; refId?: string | null; date: string; recordedBy: string; marks: readonly MushafMarkAt[] }): Promise<void> {
  if (!a.marks.length) return;
  await tx.mushafMark.createMany({
    data: a.marks.map((m) => ({
      studentId: a.studentId, source: a.source, refId: a.refId ?? null, date: day(a.date), recordedBy: a.recordedBy,
      kind: m.kind, surah: m.surah, ayah: m.ayah, word: m.word, page: pageOf(m.surah, m.ayah),
    })),
  });
}

/** يجعل الموضع في جلسة اليوم على النوع المطلوب، أو يزيله (null). إعادة الطلب لا تكرّر. */
export async function setMark(tx: Db, a: { studentId: string; source: MarkSource; refId: string | null; date: string; recordedBy: string; pos: MushafPos; kind: MarkKind | null }): Promise<void> {
  // ضغطتان متتابعتان على الموضع نفسه لا تتسابقان.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`mark:${a.studentId}:${a.date}:${posKey(a.pos)}`}))::text`;
  const where = { studentId: a.studentId, source: a.source, date: day(a.date), surah: a.pos.surah, ayah: a.pos.ayah, word: a.pos.word, removedAt: null };
  const live = await tx.mushafMark.findMany({ where, select: { id: true, kind: true } });
  if (a.kind && live.some((m) => m.kind === a.kind)) return;
  if (live.length) await tx.mushafMark.updateMany({ where, data: { removedAt: new Date() } });
  if (a.kind) await addMarks(tx, { ...a, marks: [{ ...a.pos, kind: a.kind }] });
}

/** سطر الموضع في جدول الأسطر. الصفحتان 1 و2 أسطرهما مرقّمةٌ بلا عنوان السورة، فيُؤخذ السطر من الآية. */
export async function lineOf(db: Db, page: number, pos: MushafPos, line: number): Promise<number | null> {
  const rows = await db.mushafLine.findMany({ where: { page }, orderBy: { lineNo: "asc" } });
  const has = rows.filter((r) => inRange(pos, { fromSurah: r.startSurah, fromAyah: r.startAyah, toSurah: r.endSurah, toAyah: r.endAyah }));
  return (page > 2 ? has.find((r) => r.lineNo === line) : undefined)?.lineNo ?? has[0]?.lineNo ?? null;
}

// ── سرد المُدَّكِر (المختبِر) ──

/** موضعٌ أدخله المختبِر بصفحته وسطره، أو ظلّله على المصحف (فمعه آيته وكلمته ونوعه). */
export interface RecitationErrorInput { page: number; lineNo: number; surah?: number; ayah?: number; word?: number; kind?: MarkKind }

/** يحفظ ما ظُلِّل، ويعيد أخطاء العلاج بصفحتها وسطرها. التردّد موضعٌ يُراجَع، لا خطأٌ يُعالَج. */
export async function examinerErrors(db: Db, studentId: string, recordedBy: string, errors: readonly RecitationErrorInput[], today: string): Promise<{ page: number; lineNo: number }[]> {
  await addMarks(db, { studentId, source: "EXAMINER", date: today, recordedBy, marks: readMarks(errors.filter((e) => e.kind)) });
  const out: { page: number; lineNo: number }[] = [];
  for (const e of errors) {
    if (e.kind === "HESITATION") continue;
    if (!e.kind) { out.push(e); continue; }
    const pos = readPos(e), page = pageOf(pos.surah, pos.ayah);
    const lineNo = await lineOf(db, page, pos, e.lineNo);
    if (lineNo) out.push({ page, lineNo });
  }
  return out;
}
