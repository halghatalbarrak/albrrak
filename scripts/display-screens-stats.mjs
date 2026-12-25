// تدقيق شاشات العرض — قراءة فقط، بلا أسماء أشخاصٍ ولا رموز روابط: الأنواع والأوقات ومعرّفات مقتطعة وأدوار.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const short = (id) => (id ? id.slice(0, 8) : "—");
const at = (d) => (d ? new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Riyadh" }) : "—");
try {
  const screens = await prisma.displayScreen.findMany({ orderBy: { createdAt: "asc" } });
  console.log(`شاشات في القاعدة: ${screens.length} · غير محذوفة: ${screens.filter((s) => !s.deletedAt).length}`);
  for (const s of screens) {
    const [slides, groups, schedules, links, by, log] = await Promise.all([
      prisma.displaySlide.count({ where: { screenId: s.id } }), prisma.displayGroup.count({ where: { screenId: s.id, deletedAt: null } }),
      prisma.displaySchedule.count({ where: { screenId: s.id, deletedAt: null } }), prisma.displayScreenToken.count({ where: { screenId: s.id, revokedAt: null } }),
      s.deletedById ? prisma.user.findUnique({ where: { id: s.deletedById }, select: { roles: true } }) : null,
      prisma.auditLog.findMany({ where: { entity: "DisplayScreen", entityId: s.id }, orderBy: { at: "asc" }, select: { action: true, at: true, actorId: true } }),
    ]);
    console.log(`- ${short(s.id)} ${s.kind} مفعّلة=${s.active} أُنشئت ${at(s.createdAt)} · شرائح ${slides} · مجموعات ${groups} · مواعيد ${schedules} · روابط فعّالة ${links}`);
    if (s.deletedAt) console.log(`  حُذفت ${at(s.deletedAt)} بواسطة ${short(s.deletedById)} (${by?.roles.join("+") ?? "حساب غير موجود"})`);
    for (const l of log) console.log(`  سجلّ: ${l.action} ${at(l.at)} بواسطة ${short(l.actorId)}`);
  }
} finally {
  await prisma.$disconnect();
}
