// إحصاء مُدَّكِر — قراءة فقط، بلا بيانات شخصية.
// ١) التسكينات حسب الوضع (ACTIVE/REVIEW_ONLY)
// ٢) الطاقم النشط حسب الدور (MANAGER/ADMIN/SUPERVISOR/EXAMINER)
// ٣) عدد الإسنادات النشطة (حافظ ← مشرف)
// ٤) ملفّات حفّاظٍ بلا قيدٍ نشطٍ في المُدَّكِر (لا تظهر في صفحاته)
// ٦) قواعد نقاط المُدَّكِر التلقائيّة: كم منها يعمل، وكم حافظاً كسب منها أو من غيرها — أعدادٌ فقط
// ٥) موضع بدايةٍ محفوظ (startPage) لم يُطبَّق على الأوجه — العدد فقط
// ٧) البيدر: كم ثمرةً يراها الطلاب، ولماذا لا يرون الباقي، وحال ثمرة الآيفون — بلا أسماء
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
try {
  const [modes, staff, sups, outside, positions, rules, earned] = await Promise.all([
    prisma.$queryRaw`
      SELECT mode, COUNT(*)::int AS cnt
      FROM "MuddakirProfile"
      GROUP BY mode
      ORDER BY mode
    `,
    prisma.$queryRaw`
      SELECT role, COUNT(*)::int AS cnt
      FROM "MuddakirStaff"
      WHERE "endedAt" IS NULL
      GROUP BY role
      ORDER BY role
    `,
    prisma.$queryRaw`
      SELECT COUNT(*)::int AS cnt
      FROM "MuddakirSupervision"
      WHERE "endedAt" IS NULL
    `,
    prisma.$queryRaw`
      SELECT COUNT(*) FILTER (WHERE e.id IS NOT NULL)::int AS other, COUNT(*) FILTER (WHERE e.id IS NULL)::int AS none
      FROM "MuddakirProfile" p
      LEFT JOIN "Enrollment" e ON e."studentId" = p."studentId" AND e."endedAt" IS NULL
      LEFT JOIN "Program" g ON g.id = e."programId"
      WHERE g.key IS DISTINCT FROM 'MUDDAKIR'
    `,
    prisma.$queryRaw`
      SELECT COUNT(*)::int AS saved,
        COUNT(*) FILTER (WHERE COALESCE(f.last, 0) + 1 < p."startPage")::int AS unapplied
      FROM "MuddakirProfile" p
      LEFT JOIN (SELECT "studentId", MAX(page) AS last FROM "MuddakirFace" WHERE state <> 'NEW' GROUP BY 1) f ON f."studentId" = p."studentId"
      WHERE p."startPage" IS NOT NULL AND NOT p."fromNas"
    `,
    prisma.$queryRaw`
      SELECT r."eventType"::text AS kind, COUNT(*)::int AS cnt, COUNT(*) FILTER (WHERE r.active AND i.active)::int AS live
      FROM "AutoGrantRule" r JOIN "PointItem" i ON i.id = r."pointItemId"
      WHERE r."eventType"::text LIKE 'MUDDAKIR%' GROUP BY 1 ORDER BY 1
    `,
    prisma.$queryRaw`
      SELECT COUNT(*)::int AS hafiz, COUNT(t."studentId")::int AS with_points
      FROM (SELECT DISTINCT e."studentId" FROM "Enrollment" e JOIN "Program" g ON g.id = e."programId" WHERE g.key = 'MUDDAKIR' AND e."endedAt" IS NULL) h
      LEFT JOIN (SELECT DISTINCT "studentId" FROM "PointTransaction" WHERE amount > 0) t ON t."studentId" = h."studentId"
    `,
  ]);

  console.log("\nجدول تشخيص مُدَّكِر (قراءة فقط)\n");

  console.log("١) التسكينات حسب الوضع:");
  console.log("   الوضع         | العدد");
  console.log("   --------------|------");
  if (!modes.length) {
    console.log("   (لا تسكينات)");
  } else {
    for (const r of modes) console.log(`   ${String(r.mode).padEnd(14)} | ${r.cnt}`);
  }

  console.log("\n٢) الطاقم النشط حسب الدور:");
  console.log("   الدور         | العدد");
  console.log("   --------------|------");
  if (!staff.length) {
    console.log("   (لا طاقم)");
  } else {
    for (const r of staff) console.log(`   ${String(r.role).padEnd(14)} | ${r.cnt}`);
  }

  const supCnt = sups[0]?.cnt ?? 0;
  console.log(`\n٣) الإسنادات النشطة (حافظ ← مشرف): ${supCnt}`);
  console.log(`٤) ملفّات بلا قيدٍ نشطٍ في مُدَّكِر: في برنامجٍ آخر ${outside[0].other} · بلا أيّ قيد ${outside[0].none}`);
  console.log(`٥) موضع بداية محفوظ: ${positions[0].saved} · منه لم يُطبَّق: ${positions[0].unapplied}`);
  console.log(`٦) قواعد نقاط المُدَّكِر التلقائيّة: ${rules.length ? rules.map((r) => `${r.kind} ${r.live}/${r.cnt}`).join(" · ") : "لا قاعدة"} · حفّاظ كسبوا نقاطاً: ${earned[0].with_points} من ${earned[0].hafiz}`);

  const fruits = await prisma.$queryRaw`
    SELECT LEFT(id, 8) AS id, active, "pricePoints" AS points, stock, scope::text AS scope, "approvalStatus"::text AS status, "deletedAt" IS NOT NULL AS deleted,
      "targetStudentId" IS NOT NULL OR "audienceCircleId" IS NOT NULL AS targeted, "imageUrl" IS NOT NULL OR CARDINALITY("imageUrls") > 0 AS photo, "imageUrl" AS link, "imageUrls" AS uploads,
      "nameAr" ~* '(آيفون|ايفون|أيفون|iphone)' AS iphone
    FROM "MarketItem" WHERE "itemType" = 'PRODUCT'
  `;
  const live = fruits.filter((f) => !f.deleted);
  const why = (f) => (f.deleted ? "محذوفة" : f.status !== "APPROVED" ? f.status : !f.active ? "موقوفة" : f.points < 1 ? "بلا نقاط" : f.stock !== null && f.stock < 1 ? "نفدت" : f.targeted ? "خاصّة" : "ظاهرة");
  const tally = {};
  for (const f of live) tally[why(f)] = (tally[why(f)] ?? 0) + 1;
  console.log(`٧) ثمار البيدر: ${live.length} · ${Object.entries(tally).map(([k, n]) => `${k} ${n}`).join(" · ")}`);
  const phones = fruits.filter((f) => f.iphone);
  console.log(`   ثمرة الآيفون: ${phones.length ? phones.map((f) => `${f.id} ${why(f)} · النقاط ${f.points} · الكمية ${f.stock ?? "بلا حدّ"} · لمن ${f.scope} · صورة ${f.photo ? "نعم" : "لا"}`).join(" | ") : "لا توجد"}`);
  // هل الصورة محفوظةٌ وتُفتح؟ الحالة وحدها، بلا العنوان.
  for (const f of phones) {
    for (const [field, url] of [...f.uploads.map((u) => ["imageUrls", u]), ...(f.link ? [["imageUrl", f.link]] : [])]) {
      const res = await fetch(url, { method: "HEAD" }).catch(() => null);
      const host = URL.canParse(url) && new URL(url).hostname.endsWith(".supabase.co") ? "مخزن المنصّة" : "موقع خارجيّ (يمنعه الموقع)";
      console.log(`   صورتها في ${field}: ${host} · ${res ? `${res.status} ${res.headers.get("content-type")} ${res.headers.get("content-length") ?? "?"} بايت` : "تعذّر فتحها"}`);
    }
  }
} catch (e) {
  console.error("❌ خطأ:", e?.message);
} finally {
  await prisma.$disconnect();
}
