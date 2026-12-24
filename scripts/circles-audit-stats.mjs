// أعدادٌ وحدها، قراءة فقط: (١) أيّامٌ أتقن فيها أكثر ممّن حضر ولماذا، (٢) طلابٌ بالاسم نفسه، (٣) الحلقات بأوقاتها وبرامجها.
// لا أسماء طلاب: معرّفٌ مقتطع (٨ أحرف) واسم الحلقة فقط.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const iso = (d) => d.toISOString().slice(0, 10);
const short = (id) => id.slice(0, 8);
const PRESENT = ["PRESENT", "LATE", "LEFT_EARLY"];
const norm = (s) => s.normalize("NFKD").replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/\s+/g, " ").trim();
const tally = (xs) => Object.entries(xs.reduce((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {})).map(([k, n]) => `${k} ${n}`).join(" · ") || "لا شيء";

async function main() {
  const since = new Date(Date.now() - 45 * 86_400_000);
  const [enrollments, attendance, sessions, evals, students, circles] = await Promise.all([
    prisma.enrollment.findMany({ where: { endedAt: null }, select: { studentId: true, circleId: true, circle: { select: { nameAr: true, timeSlot: true } }, program: { select: { key: true } } } }),
    prisma.attendance.findMany({ where: { date: { gte: since } }, select: { studentId: true, date: true, status: true } }),
    prisma.dailySession.findMany({ where: { date: { gte: since }, hifzMastered: true }, select: { studentId: true, date: true } }),
    prisma.qaidahDailyEval.findMany({ where: { date: { gte: since }, result: "MASTERED" }, select: { studentId: true, date: true } }),
    prisma.student.findMany({ where: { deletedAt: null }, select: { id: true, state: true, user: { select: { nameAsInId: true, birthDate: true, createdAt: true } }, guardians: { where: { status: "ACTIVE" }, select: { guardianId: true } } } }),
    prisma.circle.findMany({ where: { deletedAt: null }, select: { id: true, nameAr: true, timeSlot: true, gender: true } }),
  ]);
  const circleOf = new Map(enrollments.map((e) => [e.studentId, e]));
  const status = new Map(attendance.map((a) => [`${a.studentId}:${iso(a.date)}`, a.status]));

  console.log("═══ ١. أيّامٌ أتقن فيها أكثر ممّن حضر (آخر ٤٥ يوماً) ═══");
  const mastered = new Set([...sessions, ...evals].map((x) => `${x.studentId}:${iso(x.date)}`));
  const days = new Map();
  for (const k of mastered) {
    const [id, d] = k.split(":");
    const name = circleOf.get(id)?.circle?.nameAr;
    if (name) days.set(`${d} | ${name}`, [...(days.get(`${d} | ${name}`) ?? []), k]);
  }
  for (const [key, ks] of [...days].sort()) {
    const [d, name] = key.split(" | ");
    const present = enrollments.filter((e) => e.circle?.nameAr === name && PRESENT.includes(status.get(`${e.studentId}:${d}`))).length;
    if (ks.length > present) console.log(`${key}: أتقنوا ${ks.length} · حضروا ${present} · حالة من أتقن ولم يُحسب حاضراً: ${tally(ks.map((k) => status.get(k) ?? "بلا سجلّ حضور").filter((x) => !PRESENT.includes(x)))}`);
  }

  console.log("═══ ٢. طلابٌ بالاسم نفسه ═══");
  const groups = new Map();
  for (const s of students) { const k = norm(s.user.nameAsInId); groups.set(k, [...(groups.get(k) ?? []), s]); }
  const same = [...groups.values()].filter((g) => g.length > 1);
  console.log(`مجموعات: ${same.length}`);
  for (const g of same) {
    const births = new Set(g.map((s) => (s.user.birthDate ? iso(s.user.birthDate) : `?${s.id}`)));
    const guardians = g.map((s) => s.guardians.map((x) => x.guardianId));
    console.log(`— سجلّات ${g.length} · الميلاد ${births.size === 1 ? "واحد" : "مختلف أو غير معروف"} · وليٌّ مشترك: ${guardians[0].some((x) => guardians.slice(1).every((y) => y.includes(x))) ? "نعم" : "لا"}`);
    for (const s of g) { const e = circleOf.get(s.id); console.log(`   ${short(s.id)} · ${s.state} · ${e?.circle?.nameAr ?? "بلا حلقة"} · ${e?.program?.key ?? "بلا برنامج"} · أُضيف ${iso(s.user.createdAt)}`); }
  }
  const perStudent = tally(enrollments.map((e) => e.studentId)).split(" · ").filter((x) => !/ 1$/.test(x)).length;
  console.log(`طلابٌ لهم أكثر من قيدٍ نشط: ${perStudent}`);
  // الاسم القصير يتطابق مع أوّل اسمٍ أطول: «فلان فلان» و«فلان فلان الفلانيّ».
  const names = [...groups.keys()];
  const prefix = names.flatMap((a) => names.filter((b) => b.startsWith(`${a} `)).map((b) => [a, b]));
  console.log(`أسماءٌ يبدأ بها اسمٌ أطول: ${prefix.length}`);
  for (const pair of prefix) console.log(`   ${pair.map((k) => groups.get(k).map((s) => `${short(s.id)} · ${s.state} · ${circleOf.get(s.id)?.circle?.nameAr ?? "بلا حلقة"} · أُضيف ${iso(s.user.createdAt)}`).join(" + ")).join("  ‖  ")}`);

  console.log("═══ ٣. الحلقات بأوقاتها وبرامج طلابها ═══");
  const profiles = new Set((await prisma.muddakirProfile.findMany({ select: { studentId: true } })).map((p) => p.studentId));
  for (const c of circles) {
    const mine = enrollments.filter((e) => e.circleId === c.id);
    console.log(`${c.nameAr} · ${c.timeSlot} · طلاب ${mine.length} · ${tally(mine.map((e) => e.program?.key ?? "بلا برنامج"))} · لهم ملفّ مدّكر ${mine.filter((e) => profiles.has(e.studentId)).length}`);
  }
  const active = (id) => circleOf.get(id);
  console.log(`ملفّات المدّكر: ${profiles.size} · في حلقة ${[...profiles].filter((id) => active(id)?.circleId).length} · بلا حلقة ${[...profiles].filter((id) => active(id) && !active(id).circleId).length} · بلا قيدٍ نشط ${[...profiles].filter((id) => !active(id)).length}`);
}

main()
  .catch((e) => { console.error(e?.code ?? "failed"); process.exit(1); })
  .finally(() => prisma.$disconnect());
