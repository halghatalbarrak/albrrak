// هل يظهر تقرير يوم DAY في /reports للإدارة؟ قراءةٌ فقط بالدوال التي تستعملها الصفحة نفسها.
// السجلّ عامّ والتقرير لم يُنشر، فلا يُطبع منه رقم: ظاهرٌ أو مخفيّ فقط.
import { PrismaClient, Role } from "@prisma/client";
import { makkahDayDate } from "@/lib/makkah-day";
import type { DayReport } from "@/lib/program-reports";
import { listReports, readReport } from "@/server/program-reports";

const DAY = process.env.DAY ?? "2026-12-26";
const db = new PrismaClient();
const yes = (x: unknown) => (x ? "نعم" : "لا");

async function main() {
  const days = (await db.quranDay.findMany()).filter((d) => makkahDayDate(d.openedAt) === DAY);
  console.log(`أيّام قرآنيّة بتاريخ ${DAY}: ${days.length}، منها مغلقة: ${days.filter((d) => d.closedAt).length}`);
  const boss = { id: "report-check", roles: [Role.SUPER_ADMIN] }, reader = { id: "report-check", roles: [Role.GUARDIAN] };
  const [list, open] = [await listReports(boss, db), await listReports(reader, db)];
  const mine = list.days.filter((d) => d.date === DAY);
  console.log(`في قائمة الإدارة: ${mine.length} · كلّ تقارير الأيّام: ${list.days.length} · الأشهر: ${list.months.length} · ما يراه غير الإدارة: ${open.days.length + open.months.length}`);
  for (const d of mine) {
    const { report, published } = await readReport(boss, "day", d.id, db), r = report as DayReport;
    console.log(`${d.id.slice(0, 8)}: يُفتح نعم · منشور ${yes(published)} · تعويضيّ ${yes(r.makeup)} · الأجزاء أكبر من صفر ${yes(r.juz > 0)} · يظهر الفرق ${yes(r.change !== null)} · الحضور ${yes(r.attendance)} · الإتقان ${yes(r.mastery)} · أخطاء الجزء ${yes(r.errorsPerJuz !== null)}`);
  }
}
main().catch((e: Error) => { console.error("تعذّر:", e.name); process.exitCode = 1; }).finally(() => db.$disconnect());
