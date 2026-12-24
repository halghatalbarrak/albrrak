import type { Prisma, PrismaClient } from "@prisma/client";

import { deriveStages, juzBoundsFromHizb, memorizationOrder, type HizbRow, type MushafFaceData, type StageBound } from "@/lib/muddakir";
import { verr } from "./errors";
import { muddakirProgramId } from "./muddakir-profile";
import { getProgramSetting } from "./settings";

type Db = PrismaClient | Prisma.TransactionClient;

/** حدود المراحل الستّ، مشتقّةً من بيانات المصحف (§١). */
export async function loadStages(db: Db, programId: string): Promise<StageBound[]> {
  const juzSetting = await getProgramSetting(programId, "stageJuzCount", db as PrismaClient);
  const juzCount = typeof juzSetting === "number" && juzSetting > 0 ? juzSetting : 5;
  const hizb = (await db.hizbBoundary.findMany()) as unknown as HizbRow[];
  const mushaf = (await db.mushafFace.findMany({ select: { page: true, fromSurah: true, fromAyah: true, toSurah: true, toAyah: true } })) as MushafFaceData[];
  if (!hizb.length || !mushaf.length) throw verr("mushafHizbNotSeeded");
  return deriveStages(mushaf, juzCount, juzBoundsFromHizb(hizb));
}

/** ترتيب أوجه الحفظ بحسب اتجاه الحافظ (§١). «من البقرة» لا يحتاج حدود المراحل. */
export async function loadOrder(db: Db, fromNas: boolean): Promise<number[]> {
  if (fromNas) return memorizationOrder(await loadStages(db, await muddakirProgramId(db)), true);
  return (await db.mushafFace.findMany({ orderBy: { page: "asc" }, select: { page: true } })).map((f) => f.page);
}
