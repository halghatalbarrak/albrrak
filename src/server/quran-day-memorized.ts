import { MuddakirFaceState, type Prisma, type PrismaClient } from "@prisma/client";

import { toRanges } from "@/lib/muddakir";
import { type HizbPages, loadHizb } from "./muddakir-order";

// محفوظ الحفّاظ أحزاباً، لليوم القرآنيّ.

export interface HafizHizb {
  hizb: number; juz: number;
  /** أوّل الحزب. */
  surah: number; ayah: number;
  /** المحفوظ منه بالصفحات. */
  ranges: [number, number][];
}

export async function memorizedHizb(db: PrismaClient | Prisma.TransactionClient, ids: string[]): Promise<{ all: HizbPages[]; of: (id: string) => HafizHizb[] }> {
  const [all, faces] = await Promise.all([
    loadHizb(db),
    db.muddakirFace.findMany({ where: { studentId: { in: ids }, state: { not: MuddakirFaceState.NEW } }, orderBy: { page: "asc" }, select: { studentId: true, page: true } }),
  ]);
  return {
    all,
    of: (id) => {
      const pages = faces.filter((f) => f.studentId === id).map((f) => f.page);
      return all.flatMap(({ hizb, juz, surah, ayah, startPage, endPage }) => {
        const mine = pages.filter((p) => p >= startPage && p <= endPage);
        return mine.length ? [{ hizb, juz, surah, ayah, ranges: toRanges(mine) as [number, number][] }] : [];
      });
    },
  };
}
