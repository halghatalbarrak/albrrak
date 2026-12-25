// حساب خطّة اليوم (dry-run) لطالبٍ بمعرّفه — لا أسماء في الناتج.
// المدخلات: STUDENT_ID (env)، TODAY (env اختياريّ، yyyy-mm-dd، الافتراضيّ: اليوم بمكّة).
// الناتج: احفظ / رسّخ / راجع بحدود السور والآيات + حالة + معرّف مقتطع.
import { PrismaClient } from "@prisma/client";
import { todayTarget } from "@/server/today-target";

const prisma = new PrismaClient();

async function main() {
  const studentId = process.env.STUDENT_ID?.trim();
  if (!studentId) { console.error("❌ STUDENT_ID مطلوب"); process.exit(1); }

  const today = process.env.TODAY ? new Date(process.env.TODAY) : new Date();

  const target = await todayTarget(studentId, today, prisma);

  const idSnip = studentId.slice(0, 8);
  console.log(`\n══════════════ خطّة اليوم (dry-run) ══════════════`);
  console.log(`الطالب (أوّل ٨ حروف): ${idSnip}`);
  console.log(`التاريخ               : ${today.toISOString().slice(0, 10)}`);
  console.log(`الحالة                : ${target.status}`);

  if (target.status !== "ACTIVE") {
    console.log(`\n⚠️  الطالب ليس نشطاً في مراقي اليوم (${target.status}).`);
    return;
  }

  const nh = target.newHifz;
  if (!nh) {
    console.log(`\naحفظ: غير محدَّد`);
  } else if (nh.kind === "NO_TRACK") {
    console.log(`\naحفظ: لا مسار (NO_TRACK)`);
  } else if (nh.kind === "HELD") {
    console.log(`\naحفظ: موقوف للحصاد (HELD)`);
  } else if (nh.kind === "COMPLETED") {
    console.log(`\naحفظ: مكتمل (COMPLETED)`);
  } else {
    const kind = nh.kind === "REPEAT" ? "إعادة (REPEAT)" : "جديد";
    console.log(`\naحفظ [${kind}]: ${nh.bound.fromSurah}:${nh.bound.fromAyah} ← ${nh.bound.toSurah}:${nh.bound.toAyah}`);
  }

  if (target.tarseekh.length > 0) {
    console.log(`\nرسّخ (${target.tarseekh.length} وحدة):`);
    for (const b of target.tarseekh) console.log(`  ${b.fromSurah}:${b.fromAyah} ← ${b.toSurah}:${b.toAyah}`);
  } else {
    console.log(`\nرسّخ: لا وحدات في النافذة`);
  }

  const mr = target.murajaah;
  if (mr && mr.todaySlice.length > 0) {
    console.log(`\nراجِع — حصّة يوم ${mr.dayNo ?? "?"} من ${mr.totalStock} وحدة راسخة:`);
    for (const b of mr.todaySlice) console.log(`  ${b.fromSurah}:${b.fromAyah} ← ${b.toSurah}:${b.toAyah}`);
  } else {
    console.log(`\nراجِع: لا حصّة اليوم (${mr ? `${mr.totalStock} راسخة، لكن يومٌ بلا مراجعة` : "بلا مخزون"})`);
  }

  console.log(`\n══════════════════════════════════════════════════\n`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
