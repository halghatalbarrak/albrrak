import { Gender, ProgramKey, Role, type PrismaClient, type TimeSlot } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { makkahDayDate } from "@/lib/makkah-day";
import { emailVariants, normalizeSaudiPhone } from "@/lib/phone";
import { assertCircleOpen, getDisabledCircles } from "./circle-disable";
import { provisionStudentLogin } from "./account";
import { assertCanAddToCircle, quickAddStudent, type QuickAddStudentInput } from "./add-student";
import { computeAge } from "./age-policy";
import { listRecordableCircles } from "./attendance";
import { type AuthProvider, defaultAuthProvider } from "./auth-provider";
import { listPrograms } from "./circles";
import { verr } from "./errors";
import { listProfileValues, type ProfileKind } from "./list-values";
import { getQaidahLessons } from "./placement-actions";
import { createActivationLink } from "./user-management";

// ═══ §٧ صفحة إضافة طالب: خيارات النموذج، والتحقّق، والحفظ، ثمّ رابط التفعيل (§٣٠) ═══

/** قيمة «نوع الهوية» التي لا رقم معها. */
export const NO_ID = "بلا هوية";
/** أنواعٌ رقمها عشر خانات: الوطنيّة تبدأ بـ١ والإقامة بـ٢. */
const ID_FORMATS: Record<string, RegExp> = { "هوية وطنية": /^1\d{9}$/, "إقامة": /^2\d{9}$/ };
const ANY_ID = /^[A-Za-z0-9]{5,20}$/;
const SAUDI_MOBILE = /^9665\d{8}$/;

type Named = { id: string; nameAr: string };

export interface NewStudentForm {
  circles: { id: string; nameAr: string; teacher: string | null; timeSlot: TimeSlot }[];
  programs: Awaited<ReturnType<typeof listPrograms>>;
  lessons: Awaited<ReturnType<typeof getQaidahLessons>>;
  nationalities: Named[];
  schoolStages: Named[];
  /** null قبل تشغيل ترحيل «student_profile»: تُخفى الحقول الثلاثة. */
  profile: Record<ProfileKind, string[]> | null;
}

/** حلقاته ليضيف فيها، ولو لم يبق فيها طالب. */
async function formCircles(actorId: string, db: PrismaClient): Promise<{ id: string }[]> {
  const actor = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (actor?.roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER)) return db.circle.findMany({ where: { deletedAt: null }, select: { id: true } });
  const [own, recordable] = await Promise.all([
    db.circle.findMany({ where: { deletedAt: null, teachers: { some: { teacherId: actorId, endedAt: null } } }, select: { id: true } }),
    listRecordableCircles(actorId, db),
  ]);
  return [...own, ...recordable];
}

/** خيارات النموذج: المعلّم يرى حلقاته، والإدارة كلّ الحلقات. */
export async function getNewStudentForm(actorId: string, db: PrismaClient = prisma): Promise<NewStudentForm> {
  const active = { where: { isActive: true }, select: { id: true, nameAr: true }, orderBy: [{ ordinal: "asc" as const }, { nameAr: "asc" as const }] };
  const [mine, programs, lessons, nationalities, schoolStages, profile] = await Promise.all([
    formCircles(actorId, db),
    listPrograms(db).then((all) => all.filter((p) => p.key !== ProgramKey.MUDDAKIR)), // الحافظ يُضاف من صفحات مُدَّكِر
    getQaidahLessons(db),
    db.nationality.findMany(active),
    db.schoolStage.findMany(active),
    listProfileValues(db),
  ]);
  const circles = await db.circle.findMany({
    where: { id: { in: mine.map((c) => c.id), notIn: [...(await getDisabledCircles(db))] }, deletedAt: null },
    select: { id: true, nameAr: true, timeSlot: true, teachers: { where: { endedAt: null }, select: { teacher: { select: { nameAsInId: true } } } } },
    orderBy: { nameAr: "asc" },
  });
  const names = (kind: ProfileKind): string[] => (profile?.[kind] ?? []).filter((v) => v.isActive).map((v) => v.nameAr);
  return {
    circles: circles.map((c) => ({ id: c.id, nameAr: c.nameAr, timeSlot: c.timeSlot, teacher: c.teachers.map((t) => t.teacher.nameAsInId).join(" · ") || null })),
    programs, lessons, nationalities, schoolStages,
    profile: profile && { idType: names("idType"), familyStatus: names("familyStatus"), entityType: names("entityType") },
  };
}

export interface NewStudentInput extends QuickAddStudentInput {
  circleId: string;
  profile: Record<ProfileKind, string> | null;
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

function mobile(v: unknown): string {
  const phone = normalizeSaudiPhone(text(v));
  if (!SAUDI_MOBILE.test(phone)) throw verr("saudiMobileInvalid");
  return `+${phone}`;
}

/** يتحقّق من كلّ حقلٍ إلزاميّ ومن أنّ القيم من القوائم. الخادم هو المرجع لا النموذج. */
export function parseNewStudent(body: Record<string, unknown>, form: NewStudentForm, now: Date = new Date()): NewStudentInput {
  const nameAsInId = text(body.nameAsInId);
  if (!nameAsInId) throw verr("quickAddNameRequired");

  const pick = (key: ProfileKind): string => {
    const v = text(body[key]);
    if (!form.profile![key].includes(v)) throw verr("newStudentIncomplete");
    return v;
  };
  const profile = form.profile && { idType: pick("idType"), familyStatus: pick("familyStatus"), entityType: pick("entityType") };

  const nationalId = text(body.nationalId).replace(/\s/g, "");
  if (profile?.idType !== NO_ID && (nationalId || profile)) {
    if (!nationalId) throw verr("newStudentIncomplete");
    if (!(ID_FORMATS[profile?.idType ?? ""] ?? ANY_ID).test(nationalId)) throw verr("idNumberInvalid");
  }

  const nationality = form.nationalities.find((n) => n.id === body.nationalityId)?.nameAr;
  const schoolStage = form.schoolStages.find((n) => n.id === body.schoolStageId)?.nameAr;
  const program = form.programs.find((p) => p.id === body.programId);
  const circle = form.circles.find((c) => c.id === body.circleId);
  const gender = body.gender === "MALE" || body.gender === "FEMALE" ? Gender[body.gender] : null;
  if (!nationality || !schoolStage || !program || !circle || !gender) throw verr("newStudentIncomplete");

  const day = text(body.birthDate);
  const birthDate = new Date(`${day}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(birthDate.getTime()) || birthDate.toISOString().slice(0, 10) !== day || day < "1900-01-01" || day > makkahDayDate(now)) {
    throw verr("birthDateInvalid");
  }

  const guardianPhone = mobile(body.guardianPhone);
  const studentPhone = text(body.studentPhone) ? mobile(body.studentPhone) : undefined;

  const surah = Number(body.reachedSurah);
  const ayah = Number(body.reachedAyah);
  const lesson = form.lessons.find((l) => l.id === body.currentLessonId);
  if (program.key === ProgramKey.MARAQI && !(Number.isInteger(surah) && surah >= 1 && surah <= 114 && Number.isInteger(ayah) && ayah >= 1)) throw verr("newStudentIncomplete");
  if (program.key === ProgramKey.QAIDAH_MADANIYYAH && !lesson) throw verr("newStudentIncomplete");

  return {
    circleId: circle.id, nameAsInId, birthDate, gender, guardianPhone, studentPhone, nationality, schoolStage, profile,
    guardianName: text(body.guardianName) || undefined,
    nationalId: profile?.idType === NO_ID ? undefined : nationalId || undefined,
    programId: program.id,
    maraqi: program.key === ProgramKey.MARAQI ? { reachedSurah: surah, reachedAyah: ayah } : undefined,
    qaidah: program.key === ProgramKey.QAIDAH_MADANIYYAH && lesson ? { currentLessonId: lesson.id } : undefined,
  };
}

/** رابط: أُنشئ · له حسابٌ من قبل · لم يُنشأ (يُنشأ لاحقاً من «المستخدمون»). */
export interface AccountLink {
  who: "GUARDIAN" | "STUDENT";
  name: string;
  phone: string;
  url: string | null;
  state: "CREATED" | "HAS_ACCOUNT" | "FAILED";
}

export interface NewStudentResult { studentId: string; duplicate: boolean; links: AccountLink[] }

const errorName = (e: unknown): string => (e instanceof Error ? e.name : "unknown");

/**
 * يضيف الطالب ويسكّنه، ثمّ ينشئ روابط التفعيل.
 * الطالب ١٣+ وله جوال: رابطٌ له. ووليّ الأمر دائماً ما لم يكن له حساب (م٤: دون ١٣ يُتابَع من حسابه).
 * تعذّر الرابط (شبكة المصادقة) لا يُسقط الإضافة.
 */
export async function createNewStudent(
  actor: { id: string; roles: Role[] },
  input: NewStudentInput,
  db: PrismaClient = prisma,
  provider: AuthProvider = defaultAuthProvider,
): Promise<NewStudentResult> {
  await assertCanAddToCircle(actor.id, actor.roles, input.circleId, db);
  await assertCircleOpen(input.circleId, db);

  const age = computeAge(input.birthDate, new Date());
  const ownLogin = age >= 13 && !!input.studentPhone;
  if (ownLogin) {
    const taken = await db.user.findFirst({ where: { email: { in: emailVariants(input.studentPhone!) } }, select: { id: true } });
    if (taken || input.studentPhone === input.guardianPhone) throw verr("phoneTakenByAnother");
  }

  const { circleId, profile, ...data } = input;
  const added = await quickAddStudent(actor.id, circleId, data, db);
  if (added.duplicate) return { studentId: added.studentId, duplicate: true, links: [] };

  if (profile) {
    await db.$executeRaw`
      UPDATE "Student" SET "idType" = ${profile.idType}, "familyStatus" = ${profile.familyStatus}, "entityType" = ${profile.entityType}
      WHERE "id" = ${added.studentId}`;
  }

  const links: AccountLink[] = [];
  if (added.guardian) links.push(await guardianLink(actor, added.guardian, input.guardianPhone, db, provider));
  if (ownLogin) {
    const base = { who: "STUDENT" as const, name: input.nameAsInId, phone: input.studentPhone! };
    try {
      await provisionStudentLogin(db, { userId: added.userId, age, phone: input.studentPhone }, provider);
      links.push({ ...base, url: await createActivationLink(db, { userId: added.userId, actorId: actor.id }), state: "CREATED" });
    } catch (e) {
      console.error(`[new-student] تعذّر رابط الطالب: ${errorName(e)}`);
      links.push({ ...base, url: null, state: "FAILED" });
    }
  }
  return { studentId: added.studentId, duplicate: false, links };
}

/**
 * رابط وليّ الأمر. الرابط يضبط كلمة السرّ، فلا يُعطى لحسابٍ قائمٍ إلا للإدارة، ولوليّ أمرٍ
 * لم يُفعّل حسابه بعد، وليس له دورٌ آخر (وإلّا صار الجوال باباً إلى حساب كادر).
 */
async function guardianLink(
  actor: { id: string; roles: Role[] },
  guardian: { id: string; isNew: boolean },
  phone: string,
  db: PrismaClient,
  provider: AuthProvider,
): Promise<AccountLink> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: guardian.id },
    select: { nameAsInId: true, authId: true, email: true, roles: true },
  });
  const base = { who: "GUARDIAN" as const, name: user.nameAsInId, phone };
  if (!guardian.isNew) {
    const links = await db.activationLink.findMany({ where: { userId: guardian.id }, select: { usedAt: true } });
    const pending = !user.authId || (links.length > 0 && links.every((l) => !l.usedAt));
    const isAdmin = actor.roles.includes(Role.SUPER_ADMIN) || actor.roles.includes(Role.CIRCLE_MANAGER);
    if (!pending || !isAdmin || user.roles.some((r) => r !== Role.GUARDIAN)) return { ...base, url: null, state: "HAS_ACCOUNT" };
  }
  try {
    if (!user.authId) {
      const { authId } = await provider.createAuthUser({ email: user.email!, phone });
      await db.user.update({ where: { id: guardian.id }, data: { authId } });
    }
    return { ...base, url: await createActivationLink(db, { userId: guardian.id, actorId: actor.id }), state: "CREATED" };
  } catch (e) {
    console.error(`[new-student] تعذّر رابط وليّ الأمر: ${errorName(e)}`);
    return { ...base, url: null, state: "FAILED" };
  }
}
