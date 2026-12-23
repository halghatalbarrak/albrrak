import { prisma } from "@/lib/prisma";

// الاختبارات تتشارك عميل Prisma المفرد نفسه الذي تستعمله الخدمات (@/lib/prisma).
// صمّام أمان: يرفض التصفير على قاعدة لا يبدو اسمها اختباريًّا.
const url = process.env.DATABASE_URL ?? "";
if (!/test|localhost|127\.0\.0\.1/.test(url)) {
  throw new Error(
    "الاختبارات ترفض التشغيل: DATABASE_URL لا يشير إلى قاعدة اختبار محلية.",
  );
}

export { prisma };

/**
 * يمدّ مهلة قفل يوم الحضور فلا تُقفَل تواريخ الاختبار الثابتة بمرور الزمن.
 * للاختبارات التي ليس القفل موضوعها؛ والقفل نفسه في attendance-lock.test.ts.
 */
export async function openPastAttendanceDays(): Promise<void> {
  await prisma.setting.create({ data: { key: "attendance.lockGraceDays", value: 36_500 } });
}

/** تصفير كل الجداول بين الاختبارات — عزلٌ تام. */
export async function resetDb(): Promise<void> {
  const rows = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  if (rows.length === 0) return;
  const list = rows.map((r) => `"${r.tablename}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
}
