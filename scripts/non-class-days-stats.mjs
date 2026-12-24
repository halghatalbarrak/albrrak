// كم سُجّل في الجمعة والسبت والإجازات (وهو مخفيٌّ الآن من العرض والعدّ)، وكم نقطةً خُصمت بسببه؟ قراءة فقط، وأعدادٌ وحدها.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const iso = (d) => d.toISOString().slice(0, 10);

async function main() {
  const [holidays, attendance, sessions, evals, deferred, grants] = await Promise.all([
    prisma.annualHoliday.findMany({ where: { deletedAt: null }, select: { startsOn: true, endsOn: true } }),
    prisma.attendance.findMany({ select: { studentId: true, date: true, status: true } }),
    prisma.dailySession.findMany({ select: { studentId: true, date: true } }),
    prisma.qaidahDailyEval.findMany({ select: { studentId: true, date: true } }),
    prisma.deferredSession.findMany({ select: { studentId: true, date: true } }),
    prisma.autoGrant.findMany({ where: { reversedAt: null }, select: { studentId: true, sourceRef: true, eventType: true, pointTransactionId: true } }),
  ]);
  const kind = (d) => (new Date(`${d}T00:00:00Z`).getUTCDay() > 4 ? "جمعة وسبت" : holidays.some((h) => iso(h.startsOn) <= d && d <= iso(h.endsOn)) ? "إجازة" : null);
  const off = (rows) => rows.filter((r) => kind(iso(r.date)));
  const split = (rows) => ["جمعة وسبت", "إجازة"].map((k) => `${k} ${rows.filter((r) => kind(iso(r.date)) === k).length}`).join(" · ");
  const byStatus = {};
  const hidden = off(attendance);
  for (const a of hidden) byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;

  console.log("═══ سجلّات في غير أيّام الحلقات ═══");
  console.log(`الإجازات المُدخلة: ${holidays.length}`);
  console.log(`سجلّات الحضور: ${hidden.length} (${split(hidden)}) · طلاب ${new Set(hidden.map((a) => a.studentId)).size} · أيّام ${new Set(hidden.map((a) => iso(a.date))).size}`);
  for (const [status, n] of Object.entries(byStatus)) console.log(`  ${status}: ${n}`);
  console.log(`جلسات مراقي: ${off(sessions).length} (${split(sessions)}) · تقييمات القاعدة: ${off(evals).length} · مؤجّل: ${off(deferred).length}`);

  // مرجع المنح التلقائيّ يبدأ بتاريخ اليوم؛ المعكوس منه لا يُحسب، ولا مُدّكِر ولا المنح اليدويّ.
  const mine = grants.filter((g) => !/^(MUDDAKIR|MANUAL)/.test(g.eventType) && /^\d{4}-\d{2}-\d{2}/.test(g.sourceRef) && kind(g.sourceRef.slice(0, 10)));
  const amount = new Map((await prisma.pointTransaction.findMany({ where: { id: { in: mine.map((g) => g.pointTransactionId) } }, select: { id: true, amount: true } })).map((t) => [t.id, t.amount]));
  const sum = (rows) => rows.reduce((n, g) => n + (amount.get(g.pointTransactionId) ?? 0), 0);
  const minus = mine.filter((g) => (amount.get(g.pointTransactionId) ?? 0) < 0);
  console.log(`خصومات قائمة بسببها: ${minus.length} · النقاط المخصومة ${-sum(minus)} · طلاب ${new Set(minus.map((g) => g.studentId)).size}`);
  for (const e of new Set(mine.map((g) => g.eventType))) { const rows = mine.filter((g) => g.eventType === e); console.log(`  ${e}: ${rows.length} قيداً، صافيها ${sum(rows)}`); }
}

main()
  .catch((e) => { console.error(e?.code ?? "failed"); process.exit(1); })
  .finally(() => prisma.$disconnect());
