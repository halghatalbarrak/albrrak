import { serverText } from "@/i18n/server";
import { Role, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { aerr } from "./errors";
import { canReadStudent } from "./student-access";

const STAFF = [Role.CIRCLE_MANAGER, Role.SUPER_ADMIN, Role.REGISTRAR];

/** من يرى صورة الشهادة: الإدارة · معلّم الطالب · الطالب صاحبها · وليّه المرتبط. غيرهم ⟵ يُرفض. */
export async function assertCanViewCertificate(actorId: string, roles: string[], certId: string, db: PrismaClient = prisma): Promise<void> {
  const c = await db.certificate.findUnique({ where: { id: certId }, select: { studentId: true } });
  if (!c) throw aerr("certificateNotFound");
  if (!(await canReadStudent({ id: actorId, roles }, c.studentId, STAFF, db, false))) throw aerr("certificateOwnOrChildren");
}

// تحقّقُ الشهادة (الفكرة ١٠) — وحدةٌ خفيفةٌ بلا اعتماد المولّد الثقيل، لصفحةٍ عامّة.
// تكشف الحدّ الأدنى فقط (قرار محمد): الاسم · النوع · تاريخ الإصدار · المرتبة · الجهة.
// لا هوية، لا جوّال، لا تفاصيل تعلّم.

const TYPES = new Set(["KHATM", "MAIN_STAGE", "SUB_STAGE", "QAIDAH", "MUDDAKIR_STAGE", "MUDDAKIR_KHATM", "MUDDAKIR_TATHBIT", "MUDDAKIR_TRIAL"]);

export interface PublicCertificate {
  valid: boolean;        // صحيحةٌ وغير مُبطَلة
  revoked: boolean;
  recipientName: string; // الاسم كاملاً (قرار محمد)
  type: string;
  issuedAt: string;      // ISO YYYY-MM-DD (تُعرض هجرياً في الصفحة)
  excellent: boolean;    // مرتبة التميّز إن وُجدت
  issuer: string;
}

/** يجد شهادةً برمز التوثيق العشوائيّ ويعيد بياناتها العامّة فقط (أو null إن لم تُعرف). */
export async function getPublicCertificate(token: string, db: PrismaClient = prisma): Promise<PublicCertificate | null> {
  if (!token || token.length < 6) return null;
  const c = await db.certificate.findUnique({
    where: { verifyToken: token },
    select: { template: true, isExcellent: true, issuedAt: true, revokedAt: true, student: { select: { user: { select: { nameAsInId: true } } } } },
  });
  if (!c) return null;
  const t = await serverText();
  return {
    valid: c.revokedAt == null,
    revoked: c.revokedAt != null,
    recipientName: c.student.user.nameAsInId,
    type: TYPES.has(c.template) ? t(`cert${c.template}`) : c.template,
    issuedAt: c.issuedAt.toISOString().slice(0, 10),
    excellent: c.isExcellent,
    issuer: "حلقات الشيخ محمد البراك",
  };
}
