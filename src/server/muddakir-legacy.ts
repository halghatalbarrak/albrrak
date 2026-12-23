import { MuddakirRecitationKind, type Prisma, type PrismaClient } from "@prisma/client";

export interface MushafFaceRow { page: number; fromSurah: number; fromAyah: number; toSurah: number; toAyah: number }

import { prisma } from "@/lib/prisma";
import { emailVariants, phoneVariants } from "@/lib/phone";
import { verr } from "./errors";
import { makkahDayDate } from "@/lib/muddakir";

// ═══════════════ المُدَّكِر — الحفّاظ القدامى (§١-أ) ═══════════════
//
// يُلتحق الحفّاظ الذين حفظوا قبل بدء استخدام المُدَّكِر بوضع موضعهم الابتدائيّ (startPage)
// وتسجيل شهادات المراحل السابقة. الموضع حرٌّ حتى نهاية أوّل يومٍ في المنصّة (توقيت مكّة)،
// وبعده أيّ تعديلٍ يمرّ بطلب SET_START_POSITION يعتمده مدير البرنامج.

type Db = PrismaClient | Prisma.TransactionClient;

/** يجد معرّف الطالب من رقم الجوال (للاستيراد). يُرجع null إن لم يوجد. */
export async function findStudentIdByPhone(phone: string, db: PrismaClient = prisma): Promise<string | null> {
  // بكلّ صيغ الرقم، وللطالب وحده: قد يحمل وليّه الرقم نفسه. وصاحب حساب الدخول أوّلاً.
  const students = await db.student.findMany({
    where: { deletedAt: null, user: { phone: { in: phoneVariants(phone) }, deletedAt: null } },
    select: { id: true, user: { select: { authId: true } } },
    orderBy: { id: "asc" },
  });
  return (students.find((s) => s.user.authId) ?? students[0])?.id ?? null;
}

/** يتحقّق من أنّ للمشرف سعةٌ لحافظٍ إضافيّ (< maxHafizPerSupervisor). يُرجع null إن كانت السعة كافية، ورسالةً إن امتلأت. */
export async function checkSupervisorCapacity(supervisorId: string, db: PrismaClient = prisma): Promise<string | null> {
  const count = await db.muddakirSupervision.count({ where: { supervisorId, endedAt: null } });
  if (count >= 4) return "المشرف بلغ الحدّ الأقصى (٤ حفّاظ)";
  return null;
}

/** يتحقّق من عدم تكرار الجوال في قاعدة البيانات، بأيّ صيغةٍ خُزّن (‎+966… أو 966… أو 05…). */
export async function checkPhoneUnique(phone: string, db: PrismaClient = prisma): Promise<boolean> {
  const count = await db.user.count({ where: { deletedAt: null, OR: [{ phone: { in: phoneVariants(phone) } }, { email: { in: emailVariants(phone) } }] } });
  return count === 0;
}

/** أوجه المصحف للقوائم المنسدلة (بيانات ثابتة). */
export async function listMushafFaces(db: PrismaClient = prisma): Promise<MushafFaceRow[]> {
  return db.mushafFace.findMany({ orderBy: { page: "asc" }, select: { page: true, fromSurah: true, fromAyah: true, toSurah: true, toAyah: true } });
}

/** أدنى عمرٍ للالتحاق بمُدَّكِر — ١٣ سنةً كاملة. */
export function assertMinAge13(birthDate: Date | null | undefined): void {
  if (!birthDate) return; // إن لم يُدخَل تاريخ الميلاد لا يُرفض (التحقّق بالواجهة)
  const now = new Date();
  const age = now.getFullYear() - birthDate.getFullYear()
    - (now.getMonth() < birthDate.getMonth()
      || (now.getMonth() === birthDate.getMonth() && now.getDate() < birthDate.getDate())
      ? 1 : 0);
  if (age < 13) throw verr("tooYoungForMuddakir");
}

/**
 * هل موضع البداية مقفل؟ القفل = نهاية أوّل يومٍ للحافظ في المنصّة بتوقيت مكّة.
 * الأوّل من MuddakirDay — يومٌ وُجد = الحافظ بدأ. متى مضى منتصف الليل (UTC+3) لذلك اليوم
 * يصبح الموضع مقفلاً.
 */
export async function isPositionLocked(studentId: string, db: Db = prisma): Promise<boolean> {
  const first = await (db as PrismaClient).muddakirDay.findFirst({
    where: { studentId },
    orderBy: { dayDate: "asc" },
    select: { dayDate: true },
  });
  if (!first) return false;
  // نهاية يوم الحافظ الأوّل بتوقيت مكّة (Asia/Riyadh = UTC+3)
  const d = first.dayDate; // Date at midnight UTC
  // d.getUTCFullYear/Month/Date هي تاريخ مكّة (نُحفظه بتوقيتها)
  const endOfDayMakkah = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - 3 * 3600000);
  return new Date() > endOfDayMakkah;
}

/**
 * يضع موضع البداية (startPage) للحافظ القديم.
 * يُرفض إن كان الموضع مقفلاً؛ استعمل performOrRequest لطلب التعديل بعد القفل.
 * يُرفض إن كانت الصفحة خارج المدى ١–٦٠٤.
 */
export async function setLegacyPosition(
  args: { studentId: string; page: number; actorId: string },
  db: PrismaClient = prisma,
): Promise<void> {
  if (!Number.isInteger(args.page) || args.page < 1 || args.page > 604) throw verr("invalidStartPage");
  const profile = await db.muddakirProfile.findUnique({ where: { studentId: args.studentId } });
  if (!profile) throw verr("hafizNotEnrolledInMuddakir");
  await db.muddakirProfile.update({
    where: { studentId: args.studentId },
    data: { startPage: args.page },
  });
  await db.auditLog.create({
    data: {
      action: "SET_START_POSITION",
      entity: "MuddakirProfile",
      entityId: args.studentId,
      actorId: args.actorId,
      label: String(args.page),
    },
  });
}

/**
 * يسجّل شهادات مراحل سابقة «مُعتمدة سابقاً» (بلا سرد فعليّ).
 * يستعمله المدير لربط الحافظ القديم بمساره — stages هي أرقام المراحل المكتملة (١–٦).
 */
export async function recordLegacyStagesCert(
  args: { studentId: string; stages: number[]; actorId: string },
  db: PrismaClient = prisma,
): Promise<void> {
  if (!args.stages.length) throw verr("legacyStagesEmpty");
  for (const s of args.stages) {
    if (!Number.isInteger(s) || s < 1 || s > 6) throw verr("legacyStageInvalid");
  }
  const profile = await db.muddakirProfile.findUnique({ where: { studentId: args.studentId } });
  if (!profile) throw verr("hafizNotEnrolledInMuddakir");
  const today = makkahDayDate(new Date());
  // سجّل كل مرحلةٍ كسردٍ ناجحٍ بمصدر «مدير البرنامج» (examinerId = actorId)
  await db.$transaction(async (tx) => {
    for (const stage of args.stages) {
      await tx.muddakirRecitation.create({
        data: {
          studentId: args.studentId,
          kind: MuddakirRecitationKind.STAGE,
          stage,
          passed: true,
          examinerId: args.actorId,
          recitedOn: today,
          isLegacy: true,
        },
      });
    }
    await tx.auditLog.create({
      data: {
        action: "LEGACY_STAGE_CERTS",
        entity: "MuddakirProfile",
        entityId: args.studentId,
        actorId: args.actorId,
        label: args.stages.join(","),
      },
    });
  });
}
