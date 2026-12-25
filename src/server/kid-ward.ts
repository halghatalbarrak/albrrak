import { ProgramKey, type PrismaClient } from "@prisma/client";

import type { AyahRange } from "@/lib/mushaf/marks";
import { pageRange } from "@/lib/mushaf/audio";
import { prisma } from "@/lib/prisma";
import { getMyStudentSession } from "./me";
import { hafizHomeForUser } from "./muddakir-today-view";
import { AuthorizationError } from "./errors";

export interface KidWard { kind: "NEW" | "REPEAT" | "YESTERDAY" | "LINK" | "REVIEW" | "WARD"; ranges: AyahRange[] }

const range = ({ fromSurah, fromAyah, toSurah, toAyah }: AyahRange): AyahRange => ({ fromSurah, fromAyah, toSurah, toAyah });
/** أوجهٌ متتابعة ⟵ مقطعٌ واحد. */
function ofPages(pages: number[]): AyahRange[] {
  const out: { from: number; to: number }[] = [];
  for (const p of [...pages].sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last && p === last.to + 1) last.to = p; else out.push({ from: p, to: p });
  }
  return out.map(({ from, to }) => ({ ...pageRange(to), fromSurah: pageRange(from).fromSurah, fromAyah: pageRange(from).fromAyah }));
}

/** ورد اليوم كما تعرضه صفحة الطالب ومُدَّكِر، بمقاطعه وحدها. */
export async function kidWard(userId: string, db: PrismaClient = prisma): Promise<{ wards: KidWard[]; qaidah: boolean }> {
  const student = await db.student.findUnique({ where: { userId }, select: { id: true } });
  const hafiz = student && await db.muddakirProfile.findUnique({ where: { studentId: student.id }, select: { studentId: true } });
  const wards: KidWard[] = [];
  if (hafiz) {
    // الموقوف ومن لم يُعتمد: لا ورد له، والمصحف يبقى.
    const home = await hafizHomeForUser(userId, db).catch((e: unknown) => { if (e instanceof AuthorizationError) return null; throw e; });
    if (home?.ward) wards.push({ kind: "WARD", ranges: home.ward.wards.map(range) });
    else if (home?.phase === "MEMORIZE") {
      const { plan, reviewOnly } = home;
      wards.push(
        { kind: "YESTERDAY", ranges: ofPages(plan.yesterday) },
        { kind: "NEW", ranges: reviewOnly || plan.excused ? [] : ofPages(plan.newFaces) },
        { kind: "LINK", ranges: ofPages(plan.ribat) },
        { kind: "REVIEW", ranges: ofPages(plan.reviewSlice) },
      );
    }
  }
  const session = await getMyStudentSession(userId, db);
  const t = session.target;
  if (t?.status === "ACTIVE") {
    if (t.newHifz && "bound" in t.newHifz && t.newHifz.bound) wards.push({ kind: t.newHifz.kind === "REPEAT" ? "REPEAT" : "NEW", ranges: [range(t.newHifz.bound)] });
    wards.push({ kind: "LINK", ranges: t.tarseekh.map(range) }, { kind: "REVIEW", ranges: (t.murajaah?.todaySlice ?? []).map(range) });
  }
  return { wards: wards.filter((w) => w.ranges.length), qaidah: session.program === ProgramKey.QAIDAH_MADANIYYAH };
}
