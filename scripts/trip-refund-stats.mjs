// كم رفض وليُّ أمرٍ رحلةً بعد موافقةٍ بنقاط وبقيت نقاطه مخصومة؟ قراءة فقط، وأعدادٌ وحدها.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const sum = (rows) => rows.reduce((n, r) => n + r.pricePaid, 0);

async function main() {
  const consents = await prisma.eventConsent.findMany({ select: { decision: true, purchaseId: true, studentId: true } });
  const paid = new Map((await prisma.purchase.findMany({
    where: { id: { in: consents.map((c) => c.purchaseId).filter(Boolean) }, pricePaid: { gt: 0 } },
    select: { id: true, pricePaid: true },
  })).map((p) => [p.id, p]));
  const charged = consents.filter((c) => paid.has(c.purchaseId));
  const rejected = charged.filter((c) => c.decision === "REJECTED");

  // خصمٌ مكرّر للطالب نفسه في الرحلة نفسها (قبل إصلاح #362)
  const events = await prisma.marketItem.findMany({ where: { itemType: "EVENT" }, select: { id: true } });
  const groups = await prisma.purchase.groupBy({ by: ["studentId", "marketItemId"], where: { marketItemId: { in: events.map((e) => e.id) }, pricePaid: { gt: 0 } }, _count: { _all: true } });

  console.log("═══ نقاط الرحلات ═══");
  console.log(`كلّ القرارات: ${consents.length} · موافقات: ${consents.filter((c) => c.decision === "APPROVED").length} · رفض: ${consents.filter((c) => c.decision === "REJECTED").length}`);
  console.log(`قراراتٌ خُصمت لها نقاط: ${charged.length}`);
  console.log(`رُفضت بعد الموافقة وبقيت نقاطها مخصومة: ${rejected.length} (طلاب: ${new Set(rejected.map((c) => c.studentId)).size}، نقاط: ${sum(rejected.map((c) => paid.get(c.purchaseId)))})`);
  console.log(`خُصمت لهم الرحلة نفسها أكثر من مرّة: ${groups.filter((g) => g._count._all > 1).length}`);
}

main()
  .catch((e) => { console.error(e?.code ?? "failed"); process.exit(1); })
  .finally(() => prisma.$disconnect());
