import type { Prisma, PrismaClient } from "@prisma/client";

import { deriveStages, juzBoundsFromHizb, type HizbRow, type MushafFaceData, type StageBound } from "@/lib/muddakir";
import { verr } from "./errors";
import { muddakirProgramId } from "./muddakir-profile";
import { getProgramSetting } from "./settings";

type Db = PrismaClient | Prisma.TransactionClient;

async function deriveBounds(db: Db, juzCount: number): Promise<StageBound[]> {
  const hizb = (await db.hizbBoundary.findMany()) as unknown as HizbRow[];
  const mushaf = (await db.mushafFace.findMany({ select: { page: true, fromSurah: true, fromAyah: true, toSurah: true, toAyah: true } })) as MushafFaceData[];
  if (!hizb.length || !mushaf.length) throw verr("mushafHizbNotSeeded");
  return deriveStages(mushaf, juzCount, juzBoundsFromHizb(hizb));
}

/** حدود المراحل الستّ، مشتقّةً من بيانات المصحف (§١). */
export async function loadStages(db: Db, programId: string): Promise<StageBound[]> {
  const juzSetting = await getProgramSetting(programId, "stageJuzCount", db as PrismaClient);
  return deriveBounds(db, typeof juzSetting === "number" && juzSetting > 0 ? juzSetting : 5);
}

/** الأجزاء الثلاثون بالصفحات. */
export async function loadJuz(db: Db): Promise<{ juz: number; startPage: number; endPage: number }[]> {
  return (await deriveBounds(db, 1)).map(({ stage, startPage, endPage }) => ({ juz: stage, startPage, endPage }));
}

export interface HizbPages { hizb: number; juz: number; surah: number; ayah: number; startPage: number; endPage: number }

/** الأحزاب الستّون بصفحاتها، من HizbBoundary. الوجه المقسوم بين حزبين يتبع السابق، كالمراحل والأجزاء. */
export async function loadHizb(db: Db): Promise<HizbPages[]> {
  const [rows, mushaf] = await Promise.all([db.hizbBoundary.findMany({ orderBy: { hizb: "asc" } }), db.mushafFace.findMany()]);
  if (!rows.length || !mushaf.length) throw verr("mushafHizbNotSeeded");
  const bounds = rows.map((h) => ({ juz: h.hizb, startSurah: h.startSurahNum, startAyah: h.startAyah, endSurah: h.endSurahNum, endAyah: h.endAyah }));
  return deriveStages(mushaf, 1, bounds).map(({ startPage, endPage }, i) => ({ hizb: rows[i]!.hizb, juz: rows[i]!.juz, surah: rows[i]!.startSurahNum, ayah: rows[i]!.startAyah, startPage, endPage }));
}

/** المراحل للخطّة اليوميّة. بلا حدود الأحزاب يُعدّ المصحف مرحلةً واحدة، فيبقى اليوم عاملاً. */
export async function loadPathStages(db: Db): Promise<StageBound[]> {
  if (await db.hizbBoundary.count()) return loadStages(db, await muddakirProgramId(db));
  const { _min, _max } = await db.mushafFace.aggregate({ _min: { page: true }, _max: { page: true } });
  return _max.page ? [{ stage: 1, startJuz: 1, endJuz: 30, startPage: _min.page!, endPage: _max.page }] : [];
}

// ── آخر ضبطٍ لموضع الحافظ (muddakir-position) ──
export const POSITION_ACTION = "MUDDAKIR_POSITION";
export interface PositionChange {
  from: number; to: number; at: Date; actorId: string;
  /** بداية الجديد التي اختارها المدير مع محفوظه. null لمن ضُبط قبل النطاقات: يكمل من أبعد محفوظه كما كان. */
  start: number | null;
  /** مراحله بترتيب سردها عند الضبط — null كذلك. */
  stages: number[] | null;
}

/** آخر ضبطٍ للموضع لكلّ حافظٍ من سجلّ التدقيق. من لم يُضبط موضعه فليس فيها. */
export async function latestPositionChanges(db: Db, studentIds: string[]): Promise<Map<string, PositionChange>> {
  const rows = await db.auditLog.findMany({ where: { entity: "MuddakirProfile", entityId: { in: studentIds }, action: POSITION_ACTION }, orderBy: { at: "asc" } });
  return new Map(rows.map((row) => {
    const { from, to, stages } = JSON.parse(row.label ?? "{}") as { from: number; to: number; stages?: number[] };
    return [row.entityId, { from, to, at: row.at, actorId: row.actorId, start: stages ? to : null, stages: stages ?? null }];
  }));
}
export async function latestPositionChange(db: Db, studentId: string): Promise<PositionChange | null> {
  return (await latestPositionChanges(db, [studentId])).get(studentId) ?? null;
}
