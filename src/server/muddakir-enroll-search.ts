import { type Prisma, type PrismaClient } from "@prisma/client";

import { normalizeArabic } from "@/lib/normalize-arabic";
import { phoneVariants } from "@/lib/phone";
import { prisma } from "@/lib/prisma";
import { muddakirProgramId } from "./muddakir-profile";

// «إلحاق طالب من الحلقات»: الموضع الوحيد الذي يظهر فيه طالبٌ غير ملحقٍ بالمُدَّكِر. البحث في الخادم،
// ولا يخرج منه اسمٌ قبل ٣ أحرفٍ أو رقم جوالٍ كامل، ولا أكثر من عشرة.

export const ENROLL_SEARCH_LIMIT = 10;
const MIN_LETTERS = 3;
const MIN_PHONE_DIGITS = 9; // 5XXXXXXXX أقصر صيغةٍ كاملة

export interface EnrollableStudent { studentId: string; name: string; circleName: string | null }
export interface EnrollSearchResult { results: EnrollableStudent[]; more: boolean }

const NONE: EnrollSearchResult = { results: [], more: false };
const select = {
  id: true,
  user: { select: { nameAsInId: true } },
  enrollments: { where: { endedAt: null }, take: 1, select: { circle: { select: { nameAr: true } } } },
} satisfies Prisma.StudentSelect;
const toRow = (s: Prisma.StudentGetPayload<{ select: typeof select }>): EnrollableStudent =>
  ({ studentId: s.id, name: s.user.nameAsInId, circleName: s.enrollments[0]?.circle?.nameAr ?? null });

/** من له قيدٌ نشطٌ ببرنامجٍ غير المُدَّكِر، بجزءٍ من اسمه أو بجواله أو جوال وليّه كاملاً. */
export async function searchEnrollable(q: string, db: PrismaClient = prisma): Promise<EnrollSearchResult> {
  const query = normalizeArabic(q);
  const phone = /^\+?[\d\s-]+$/.test(query) ? query.replace(/\D/g, "") : null;
  if (phone === null ? query.replace(/\s/g, "").length < MIN_LETTERS : phone.length < MIN_PHONE_DIGITS) return NONE;

  const where: Prisma.StudentWhereInput = {
    deletedAt: null,
    enrollments: { some: { endedAt: null, programId: { not: await muddakirProgramId(db) } } },
  };
  let ids: string[] | undefined;
  if (phone === null) {
    // التطبيع (الهمزات والتشكيل) لا تعرفه قاعدة البيانات، فتُطابَق الأسماء هنا في الخادم.
    const words = query.split(" ");
    const names = await db.student.findMany({ where, select: { id: true, user: { select: { nameAsInId: true } } } });
    ids = names.filter((s) => { const name = normalizeArabic(s.user.nameAsInId); return words.every((w) => name.includes(w)); }).map((s) => s.id);
    if (!ids.length) return NONE;
  }
  const phoneIs = { phone: { in: phoneVariants(phone ?? "") } };
  const rows = await db.student.findMany({
    where: ids ? { id: { in: ids } } : { ...where, OR: [{ user: phoneIs }, { guardians: { some: { status: "ACTIVE", guardian: phoneIs } } }] },
    select,
    orderBy: [{ user: { nameAsInId: "asc" } }, { id: "asc" }],
    take: ENROLL_SEARCH_LIMIT + 1,
  });
  return { results: rows.slice(0, ENROLL_SEARCH_LIMIT).map(toRow), more: rows.length > ENROLL_SEARCH_LIMIT };
}

/** الطالب الذي فُتح نموذج الإلحاق له من صفحة الطلبات — ليظهر اسمه. */
export async function enrollableById(studentId: string, db: PrismaClient = prisma): Promise<EnrollSearchResult> {
  const s = await db.student.findFirst({ where: { id: studentId, deletedAt: null }, select });
  return s ? { results: [toRow(s)], more: false } : NONE;
}
