// تدقيق: أعداد أولياء الأمور في الحلقات المستهدفة لحدثٍ قادم.
// لا بيانات شخصية في المخرجات — أعداد وأسماء حلقات ومعرّفات مقتطعة (٨ أحرف) فقط.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const eventMetaIdArg = process.env.EVENT_META_ID?.trim() ?? "";

  // الحدث: إمّا مُحدَّد بمتغيّر البيئة، أو أوّل حدثٍ قادم.
  let meta;
  if (eventMetaIdArg) {
    meta = await prisma.eventMeta.findUnique({
      where: { id: eventMetaIdArg },
      select: { id: true, targetCircleIds: true, departureAt: true, marketItemId: true },
    });
  } else {
    meta = await prisma.eventMeta.findFirst({
      where: { departureAt: { gt: new Date() }, publishedAt: { not: null } },
      orderBy: { departureAt: "asc" },
      select: { id: true, targetCircleIds: true, departureAt: true, marketItemId: true },
    });
  }
  if (!meta) {
    console.log("لا حدث قادم.");
    return;
  }

  const item = await prisma.marketItem.findUnique({
    where: { id: meta.marketItemId },
    select: { nameAr: true },
  });

  console.log("═══ تدقيق أولياء أمور الحدث ═══");
  console.log(`الحدث: ${meta.id.slice(0, 8)} | ${item?.nameAr ?? "—"} | ${meta.departureAt.toISOString().slice(0, 10)}`);
  console.log(`الحلقات المستهدفة: ${meta.targetCircleIds.length}`);

  if (!meta.targetCircleIds.length) {
    console.log("⚠ لا حلقات مستهدفة في هذا الحدث.");
    return;
  }

  // أسماء الحلقات
  const circles = await prisma.circle.findMany({
    where: { id: { in: meta.targetCircleIds } },
    select: { id: true, nameAr: true },
  });
  for (const c of circles) {
    console.log(`  · ${c.nameAr}`);
  }

  // ١) الطلاب المقيَّدون في الحلقات المستهدفة
  const enrollments = await prisma.enrollment.findMany({
    where: { endedAt: null, circleId: { in: meta.targetCircleIds } },
    select: { studentId: true },
  });
  const studentIds = [...new Set(enrollments.map((e) => e.studentId))];
  console.log(`\nالطلاب المقيَّدون: ${studentIds.length}`);

  if (!studentIds.length) {
    console.log("⚠ لا طلاب مقيَّدون.");
    return;
  }

  // ٢) الطلاب الذين لديهم GuardianLink (ولي أمر بحساب مرتبط)
  const links = await prisma.guardianLink.findMany({
    where: { studentId: { in: studentIds }, status: "ACTIVE" },
    select: { studentId: true },
    distinct: ["studentId"],
  });
  const linkedStudentIds = new Set(links.map((l) => l.studentId));

  // ٣) الطلاب بلا GuardianLink — نبحث عن جوال في الطلب
  const unlinkedIds = studentIds.filter((id) => !linkedStudentIds.has(id));
  const apps = await prisma.application.findMany({
    where: { studentId: { in: unlinkedIds }, guardianPhone: { not: "" } },
    select: { studentId: true, guardianPhone: true },
  });

  // نجمع الهواتف الفريدة (بلا تكرار)
  const phoneMap = new Map(); // phone → Set<studentId>
  for (const app of apps) {
    if (!app.studentId) continue;
    const phone = app.guardianPhone.trim();
    if (!phone) continue;
    if (!phoneMap.has(phone)) phoneMap.set(phone, new Set());
    phoneMap.get(phone).add(app.studentId);
  }

  const studentsWithPhone = new Set(apps.map((a) => a.studentId).filter(Boolean));
  const studentsNoPhone = unlinkedIds.filter((id) => !studentsWithPhone.has(id));

  // ٤) الهواتف الموجودة في مستخدمٍ حاليّ (أُنشئ حسابٌ بالجوال من قبل)
  const phones = [...phoneMap.keys()];
  let usersWithPhone = 0;
  if (phones.length) {
    usersWithPhone = await prisma.user.count({
      where: { phone: { in: phones } },
    });
  }

  console.log("─────────────────────────────────");
  console.log(`مرتبطٌ بوليّ أمر (GuardianLink):    ${linkedStudentIds.size}`);
  console.log(`جوال متاح، بلا حساب وليّ أمر:       ${studentsWithPhone.size}  (${phoneMap.size} رقم فريد، منها ${usersWithPhone} بحساب موجود)`);
  console.log(`بلا جوال في طلب القيد:               ${studentsNoPhone.length}`);
  console.log("─────────────────────────────────");
  console.log(`المجموع الكلّي:                       ${studentIds.length}`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
