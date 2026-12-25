import { ProgramKey, StageKind, type Prisma, type PrismaClient } from "@prisma/client";

import { maraqiKey, maraqiKeySpan } from "@/lib/maraqi-order";
import { makkahDayStart } from "@/lib/makkah-day";
import { buildScope, type Bounds, type HizbBounds, type ScopeStep } from "./hasad-scope";
import { SURAH_AYAH_COUNTS } from "./quran-ordinal";

// محفوظ الطالب الذي يُحصد: ما أتقنه في الجلسات، وما سُكّن عليه قبل المنصّة، وما حفظه خارج الترتيب.

type Db = PrismaClient | Prisma.TransactionClient;
const ayahCount = (s: number) => SURAH_AYAH_COUNTS[s];

/**
 * أبعد موضعٍ أتقنه كلُّ طالب بترتيب الحفظ (مدى الجلسة كلّه لا نهايتها وحدها، وموضع التسكين).
 * بلا محفوظٍ ⟵ لا يُذكر. و`exceptDay`: يومٌ لا تُحسب جلسته.
 */
export async function memorizedUpTo(studentIds: string[], db: Db, exceptDay?: Date): Promise<Map<string, number>> {
  const [placements, sessions] = await Promise.all([
    db.maraqiPlacement.findMany({ where: { studentId: { in: studentIds } }, select: { studentId: true, reachedSurah: true, reachedAyah: true, updatedAt: true } }),
    db.dailySession.findMany({
      where: { studentId: { in: studentIds }, hifzMastered: true, hifzFromSurah: { not: null }, hifzToSurah: { not: null }, ...(exceptDay ? { date: { not: exceptDay } } : {}) },
      select: { studentId: true, date: true, hifzFromSurah: true, hifzFromAyah: true, hifzToSurah: true, hifzToAyah: true },
    }),
  ]);
  const out = new Map<string, number>();
  const raise = (id: string, k: number) => out.set(id, Math.max(out.get(id) ?? 0, k));
  const placedOn = new Map(placements.map((p) => [p.studentId, makkahDayStart(p.updatedAt)]));
  for (const p of placements) if (p.reachedSurah != null) raise(p.studentId, maraqiKey(p.reachedSurah, p.reachedAyah ?? 1));
  for (const s of sessions) {
    const from = placedOn.get(s.studentId);
    if (!from || s.date >= from) {
      const range = { fromSurah: s.hifzFromSurah!, fromAyah: s.hifzFromAyah ?? 1, toSurah: s.hifzToSurah!, toAyah: s.hifzToAyah ?? 1 };
      raise(s.studentId, maraqiKeySpan(range, ayahCount).last);
    }
  }
  return out;
}

export interface HizbRow extends HizbBounds { /** أوّل موضعٍ وآخره بترتيب الحفظ. */ first: number; last: number }

/** أحزاب مراقي بترتيب إتمامها. */
export async function loadHizbs(db: Db): Promise<HizbRow[]> {
  const rows = await db.stage.findMany({
    where: { kind: StageKind.SUB_STAGE, program: { key: ProgramKey.MARAQI }, hizbNumber: { not: null }, fromSurah: { not: null }, fromAyah: { not: null }, toSurah: { not: null }, toAyah: { not: null } },
    select: { id: true, nameAr: true, hizbNumber: true, fromSurah: true, fromAyah: true, toSurah: true, toAyah: true },
  });
  return rows
    .map((h) => {
      const bounds = { fromSurah: h.fromSurah!, fromAyah: h.fromAyah!, toSurah: h.toSurah!, toAyah: h.toAyah! };
      return { id: h.id, hizb: h.hizbNumber!, label: h.nameAr, ...bounds, ...maraqiKeySpan(bounds, ayahCount) };
    })
    .sort((a, b) => a.last - b.last);
}

/** نطاقات المحفوظ خارج الترتيب المسكَّن (JSON)، متجاهلاً التالف. */
export function parseOutOfOrder(raw: unknown): Bounds[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Partial<Bounds>[]).filter((r): r is Bounds => [r?.fromSurah, r?.fromAyah, r?.toSurah, r?.toAyah].every((n) => typeof n === "number"));
}

/** نطاق الحصاد كاملاً. فارغٌ لمن لا محفوظ له. */
export async function loadScope(studentId: string, db: Db): Promise<{ upToKey: number; steps: ScopeStep[] }> {
  const [reach, placement, faces, hizbs] = await Promise.all([
    memorizedUpTo([studentId], db),
    db.maraqiPlacement.findUnique({ where: { studentId }, select: { outOfOrder: true } }),
    db.mushafFace.findMany(), loadHizbs(db),
  ]);
  const outOfOrder = parseOutOfOrder(placement?.outOfOrder);
  const upToKey = reach.get(studentId);
  // خارج الترتيب وحده: لا موضع بالترتيب بعد، فيُسمَع ما حفظه منها.
  if (upToKey === undefined && outOfOrder.length === 0) return { upToKey: -1, steps: [] };
  return { upToKey: upToKey ?? -1, steps: buildScope({ upToKey: upToKey ?? -1, outOfOrder, faces, hizbs }) };
}
