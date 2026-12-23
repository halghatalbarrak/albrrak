import { type Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { canonicalEmail, emailVariants, normalizeSaudiPhone } from "@/lib/phone";
import { computeAge } from "./age-policy";
import { type AuthProvider, defaultAuthProvider } from "./auth-provider";
import { aerr, verr } from "./errors";

type Db = PrismaClient | Prisma.TransactionClient;

const isDuplicate = (e: unknown): boolean => {
  const status = (e as { status?: number }).status;
  return status === 409 || status === 422 || /exist|registered|duplicate|already/i.test(e instanceof Error ? e.message : "");
};

/**
 * يضمن أنّ للمستخدم حساب دخولٍ يطابق جواله المسجّل، ويعيد بريد دخوله (المشتقّ من الجوال).
 * هو المدخل الواحد قبل إصدار أيّ رابط تفعيل. نداءٌ شبكيّ، فلا يُستدعى داخل معاملة.
 *   بلا حساب ⟵ يُنشأ. · حسابٌ ببريدٍ لا يطابق جواله ⟵ يُصحَّح، وإلّا لم يدخل به أبداً.
 * يرمي بالسبب: دون ١٣ (م٤) · معطّل · بلا جوال · الجوال هويّةُ دخولِ غيره.
 */
export async function ensureLogin(
  userId: string,
  db: PrismaClient = prisma,
  provider: AuthProvider = defaultAuthProvider,
): Promise<string> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { authId: true, email: true, phone: true, birthDate: true, isActive: true, deletedAt: true },
  });
  if (!user || user.deletedAt) throw verr("userNotFound");
  if (user.birthDate && computeAge(user.birthDate, new Date()) < 13) throw aerr("noLoginUnderThirteen");
  if (!user.isActive) throw verr("accountDisabled");
  if (!user.phone) throw verr("accountNeedsPhone");
  if (user.phone.replace(/\D/g, "").length < 6) throw verr("phoneInvalidForAccount");
  if (await phoneOwner(user.phone, userId, db)) throw verr("phoneTakenByAnother");

  const valid = user.email !== null && emailVariants(user.phone).includes(user.email);
  if (user.authId && valid) return user.email!;

  const email = valid ? user.email! : canonicalEmail(user.phone);
  let authId = user.authId;
  if (authId) await provider.updateEmail({ authId, email });
  else authId = await createOrAdopt(email, user.phone, db, provider);
  await db.user.update({ where: { id: userId }, data: { authId, email } });
  return email;
}

/** من يملك هويّة الدخول بهذا الجوال غير المستخدم نفسه. (جوالٌ مكرّر عند ابنٍ بلا حساب لا يمنع وليّه.) */
export function phoneOwner(phone: string, userId: string, db: Db): Promise<{ id: string } | null> {
  return db.user.findFirst({ where: { id: { not: userId }, email: { in: emailVariants(phone) } }, select: { id: true } });
}

/** حسابٌ جديد. وإن وُجد في خدمة الدخول حسابٌ بالبريد نفسه بلا صاحبٍ في المنصّة (بقيّة محاولةٍ لم تكتمل) استُعمل. */
async function createOrAdopt(email: string, phone: string, db: PrismaClient, provider: AuthProvider): Promise<string> {
  const canon = normalizeSaudiPhone(phone);
  try {
    return (await provider.createAuthUser({ email, phone: canon.startsWith("966") ? `+${canon}` : phone })).authId;
  } catch (e) {
    if (!isDuplicate(e)) throw e;
    const { authId } = await provider.findAuthUser({ email });
    if (await db.user.findUnique({ where: { authId }, select: { id: true } })) throw verr("phoneTakenByAnother");
    return authId;
  }
}
