// من لا يستطيع الدخول ولماذا؟ — قراءة فقط (معاملة READ ONLY)، وأعدادٌ وحدها: لا أسماء ولا جوالات ولا معرّفات.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

/** يطابق src/lib/phone.ts. */
const canon = (phone) => {
  let d = (phone ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("966")) return d;
  if (d.startsWith("0") && d.length === 10 && d[1] === "5") return "966" + d.slice(1);
  if (d.startsWith("5") && d.length === 9) return "966" + d;
  return d;
};
const emailOf = (phone) => `u${canon(phone)}@albrrak.app`;
const age = (d) => (Date.now() - new Date(d).getTime()) / (365.25 * 86_400_000);

function report(title, users, owners, auth, activated) {
  const n = {};
  const add = (k) => { n[k] = (n[k] ?? 0) + 1; };
  for (const u of users) {
    if (u.birthDate && age(u.birthDate) < 13) { add("دون ١٣ (لا حساب له بالقاعدة)"); continue; }
    if (!u.birthDate) add("• منهم: بلا تاريخ ميلاد");
    if (!u.isActive) { add("حسابه معطّل"); continue; }
    if (!u.phone) { add(u.authId ? "له حساب، وجواله غير مسجّل" : "لا حساب: بلا جوال"); continue; }
    if (canon(u.phone).length !== 12 || !canon(u.phone).startsWith("9665")) add("• منهم: جواله ليس جوالاً سعوديّاً سليماً");
    if ((owners.get(emailOf(u.phone)) ?? new Set([u.id])).size > 1 || !(owners.get(emailOf(u.phone)) ?? new Set([u.id])).has(u.id)) {
      add("• منهم: جواله مسجّل لحسابٍ آخر أيضاً");
      for (const id of owners.get(emailOf(u.phone)) ?? []) {
        const o = users.all.get(id);
        if (id !== u.id) add(`• الآخر: ${o.roles.join("+") || "بلا دور"} · ${o.authId ? "له حساب دخول" : "بلا حساب"} · ${o.email === emailOf(u.phone) ? "بريد الدخول محجوز له" : "بريد الدخول ليس له"} · ${o.birthDate ? (age(o.birthDate) < 13 ? "دون ١٣" : "١٣ فأكثر") : "بلا ميلاد"}${o.guardianOf.some((g) => g.studentId === u.student?.id) || u.guardianOf.some((g) => g.studentId === o.student?.id) ? " · وليٌّ وابنه" : ""}`);
      }
    }
    if (!u.authId) { add("لا حساب: أُضيف بلا حساب دخول"); continue; }
    const a = auth?.get(u.authId);
    if (auth && !a) { add("حسابه غير موجود في خدمة الدخول"); continue; }
    if (auth && !a.confirmed) add("• منهم: بريد دخوله غير مؤكَّد");
    if (a?.signedIn) { add("دخل من قبل"); if (a.email !== emailOf(u.phone)) add("• منهم: يدخل بجوالٍ غير المسجّل الآن"); continue; }
    if (auth && a.email !== emailOf(u.phone)) { add("له حساب لا يطابق جواله، فلا يدخل"); continue; }
    if (auth && !a.hasPassword) { add("له حساب بلا كلمة سرّ: لم يصله رابط أو لم يستعمله"); continue; }
    add(auth ? "له كلمة سرّ ولم يدخل" : activated.has(u.id) ? "اختار كلمة سرّه" : "له حساب ولم يختر كلمة سرّ");
  }
  console.log(`\n${title}: ${users.length}`);
  for (const [k, v] of Object.entries(n).sort((x, y) => x[0].startsWith("•") - y[0].startsWith("•") || y[1] - x[1])) console.log(`   ${k}: ${v}`);
}

try {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const users = await tx.user.findMany({
      where: { deletedAt: null },
      select: {
        id: true, authId: true, phone: true, email: true, birthDate: true, isActive: true, roles: true,
        student: { select: { id: true, deletedAt: true } },
        guardianOf: { where: { status: "ACTIVE", student: { deletedAt: null } }, select: { studentId: true } },
      },
    });
    const enrolled = new Set((await tx.enrollment.findMany({ where: { endedAt: null, program: { key: "MUDDAKIR" } }, select: { studentId: true } })).map((e) => e.studentId));
    const activated = new Set((await tx.activationLink.findMany({ where: { usedAt: { not: null } }, select: { userId: true } })).map((l) => l.userId));
    const owners = new Map();
    for (const u of users) for (const key of new Set([u.phone && emailOf(u.phone), u.email].filter(Boolean))) owners.set(key, (owners.get(key) ?? new Set()).add(u.id));

    let auth = null;
    const [{ ok }] = await tx.$queryRaw`SELECT (to_regclass('auth.users') IS NOT NULL AND has_table_privilege(to_regclass('auth.users'), 'SELECT')) AS ok`;
    if (ok) {
      const rows = await tx.$queryRaw`SELECT id::text AS id, email, last_sign_in_at IS NOT NULL AS "signedIn", email_confirmed_at IS NOT NULL AS confirmed, COALESCE(encrypted_password, '') <> '' AS "hasPassword" FROM auth.users`;
      auth = new Map(rows.map((r) => [r.id, r]));
      const linked = new Set(users.map((u) => u.authId).filter(Boolean));
      console.log(`خدمة الدخول: ${rows.length} حساباً، منها بلا مستخدمٍ في المنصّة: ${rows.filter((r) => !linked.has(r.id)).length}`);
    } else console.log("خدمة الدخول: لا إذن بقراءة جدولها.");

    const all = new Map(users.map((u) => [u.id, u]));
    const pick = (fn) => Object.assign(users.filter(fn), { all });
    report("حفّاظ المُدَّكِر", pick((u) => u.student && !u.student.deletedAt && enrolled.has(u.student.id)), owners, auth, activated);
    report("أولياء الأمور", pick((u) => u.guardianOf.length > 0), owners, auth, activated);
  }, { timeout: 60_000, maxWait: 20_000 });
} catch (e) {
  // الرمز وحده: نصّ الخطأ قد يحمل رابط الاتّصال.
  console.error("تعذّر الإحصاء:", e?.code ?? e?.name ?? "خطأ");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
