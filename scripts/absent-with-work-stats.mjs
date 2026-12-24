// كم يوماً سُجّل «غائب» وفيه حفظٌ أو ترسيخٌ أو مراجعةٌ أو درس؟ وكم منها حُفظ من شاشة «الحضور»؟ قراءة فقط، وأعدادٌ وحدها.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const FROM = new Date("2026-09-23T00:00:00Z"); // قلبُ أصل الحضور إلى «غائب»
const iso = (d) => d.toISOString().slice(0, 10);

async function main() {
  const [absent, sessions, evals, saves, circles] = await Promise.all([
    prisma.attendance.findMany({ where: { date: { gte: FROM }, status: "ABSENT_UNEXCUSED" }, select: { studentId: true, circleId: true, date: true } }),
    prisma.dailySession.findMany({ where: { date: { gte: FROM }, OR: [{ hifzMastered: { not: null } }, { tarseekhDone: true }, { murajaahDone: true }] }, select: { studentId: true, date: true } }),
    prisma.qaidahDailyEval.findMany({ where: { date: { gte: FROM }, result: { not: "DEFERRED" } }, select: { studentId: true, date: true } }),
    prisma.event.findMany({ where: { type: "ATTENDANCE_RECORDED", createdAt: { gte: FROM } }, select: { subjectId: true, payload: true } }),
    prisma.circle.findMany({ select: { id: true, nameAr: true } }),
  ]);
  const worked = new Set([...sessions, ...evals].map((s) => `${s.studentId}|${iso(s.date)}`));
  const valid = saves.filter((e) => String(e.payload?.date) >= iso(FROM));
  const saved = new Set(valid.map((e) => `${e.subjectId}|${e.payload.date}`));
  const hit = absent.filter((a) => worked.has(`${a.studentId}|${iso(a.date)}`));
  const fromPage = hit.filter((a) => saved.has(`${a.circleId}|${iso(a.date)}`));
  const inSaved = absent.filter((a) => saved.has(`${a.circleId}|${iso(a.date)}`));

  console.log("═══ «غائب» منذ 2026-09-23 ═══");
  console.log(`كلّ سجلّات «غائب»: ${absent.length}`);
  console.log(`«غائب» وفي يومه عملٌ مسجَّل: ${hit.length} (طلاب: ${new Set(hit.map((a) => a.studentId)).size}، أيّام: ${new Set(hit.map((a) => iso(a.date))).size})`);
  console.log(`  منها في حلقةٍ ويومٍ حُفظا من شاشة الحضور: ${fromPage.length}`);
  console.log(`مرّات الحفظ من شاشة الحضور: ${valid.length} (حلقة ويوم: ${saved.size})، وكان الكلّ فيها غائبين: ${valid.filter((e) => e.payload.total > 0 && e.payload.absent === e.payload.total).length}`);
  console.log(`سجلّات «غائب» في تلك الأيّام: ${inSaved.length}`);
  const grants = await prisma.autoGrant.findMany({ where: { eventType: "ATTENDANCE_ABSENT", reversedAt: null, sourceRef: { gte: iso(FROM) } }, select: { studentId: true, sourceRef: true } });
  const charged = new Set(grants.map((g) => `${g.studentId}|${g.sourceRef}`));
  console.log(`  خُصمت لها نقاط غياب: ${inSaved.filter((a) => charged.has(`${a.studentId}|${iso(a.date)}`)).length}`);
  const rules = await prisma.autoGrantRule.findMany({ where: { active: true, eventType: { in: ["ATTENDANCE_PRESENT", "ATTENDANCE_LATE", "ATTENDANCE_ABSENT"] } }, select: { eventType: true, pointItemId: true } });
  const items = new Map((await prisma.pointItem.findMany({ where: { id: { in: rules.map((r) => r.pointItemId) } } })).map((i) => [i.id, i]));
  for (const r of rules) { const i = items.get(r.pointItemId); console.log(`  بند ${r.eventType}: ${i?.value} · حدّه ${i?.limitPeriod} ${i?.limitCount ?? "-"} · مفعّل ${i?.active}`); }
  for (const c of circles) {
    const n = hit.filter((a) => a.circleId === c.id).length;
    if (n) console.log(`  ${c.nameAr}: ${n}`);
  }
}

main()
  .catch((e) => { console.error(e?.code ?? "failed"); process.exit(1); })
  .finally(() => prisma.$disconnect());
