import { Gender, Role, StudentState, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { enrollInMuddakir } from "./muddakir-enrollment";
import type { FaceRange } from "@/lib/muddakir";
import { assertPosition, setStartPosition } from "./muddakir-position";
import { assertMinAge13, checkPhoneUnique } from "./muddakir-legacy";
import { verr } from "./errors";
import { endTrial } from "./muddakir-trial-period";
import { type AuthProvider, defaultAuthProvider } from "./auth-provider";
import { emitEvent } from "./events";
import { ensureLogin } from "./login-account";
import { createActivationLink } from "./user-management";

export interface AddHafizInput {
  name?: string;
  phone?: string;
  birthDate?: string;
  gender?: string;
  supervisorId?: string;
  track?: number;
  isLegacy?: boolean;
  stage?: number;
  startPage?: number;
  /** اتجاه الحفظ «من الناس» (§١). */
  fromNas?: boolean;
  /** المحفوظ السابق للحافظ القديم: نطاقٌ أو أكثر. */
  memorized?: FaceRange[];
}

export interface AddHafizResult {
  studentId: string;
  userId: string;
  login: HafizLogin;
}

/** رابط تفعيل الحافظ، أو سبب عدم إنشائه. الإضافة لا تسقط بسببه. */
export type HafizLogin =
  | { state: "CREATED"; name: string; phone: string; url: string }
  | { state: "NO_PHONE" | "NO_BIRTHDATE" | "FAILED" };

/** ينشئ حافظاً جديداً مع ملفّ مُدّكِر — المدير فقط. */
export async function addHafizToMuddakir(
  actorId: string,
  input: AddHafizInput,
  db: PrismaClient = prisma,
  provider: AuthProvider = defaultAuthProvider,
): Promise<AddHafizResult> {
  const name = (input.name ?? "").trim();
  if (!name) throw verr("quickAddNameRequired");

  const phone = input.phone?.trim() || undefined;
  if (phone && !/^966\d{9}$/.test(phone)) throw verr("invalidPhoneFormat");
  if (phone) {
    const unique = await checkPhoneUnique(phone, db);
    if (!unique) throw verr("phoneAlreadyUsed");
  }

  const gender = input.gender === "FEMALE" ? Gender.FEMALE : Gender.MALE;

  let birthDate: Date | undefined;
  if (input.birthDate) {
    const d = new Date(input.birthDate);
    if (!isNaN(d.getTime())) birthDate = d;
  }
  if (birthDate) assertMinAge13(birthDate);

  const isLegacy = !!input.isLegacy;
  const stage =
    typeof input.stage === "number" && Number.isInteger(input.stage) && input.stage >= 1 && input.stage <= 6
      ? input.stage
      : undefined;
  const startPage =
    typeof input.startPage === "number" && Number.isInteger(input.startPage) && input.startPage >= 1 && input.startPage <= 604
      ? input.startPage
      : undefined;
  if (isLegacy && input.memorized) assertPosition(startPage, input.memorized);
  const supervisorId = input.supervisorId?.trim() || undefined;
  const track = ([1, 2, 3] as number[]).includes(input.track ?? 0) ? (input.track as 1 | 2 | 3) : 1;

  const { studentId, userId } = await db.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        nameAsInId: name,
        birthDate: birthDate ?? null,
        gender,
        phone: phone ? `+${phone}` : null, // الصيغة الموحّدة، كبقيّة المنصّة
        roles: [Role.STUDENT],
        authId: null,
      },
    });
    const student = await tx.student.create({ data: { userId: user.id, state: StudentState.IN_MARAQI } });
    await tx.auditLog.create({
      data: { action: "CREATE", entity: "Student", entityId: student.id, actorId, label: "muddakir-add-hafiz" },
    });
    return { studentId: student.id, userId: user.id };
  });

  await enrollInMuddakir({ studentId, actorId, track, supervisorId }, db);
  if (isLegacy) await endTrial(studentId, actorId, db); // ليس مستجدّاً

  await setStartPosition({ studentId, actorId, fromNas: input.fromNas === true, ...(isLegacy ? { stage, page: startPage, memorized: input.memorized } : {}) }, db);

  return { studentId, userId, login: await hafizLogin(actorId, userId, { name, phone, birthDate }, db, provider) };
}

async function hafizLogin(
  actorId: string,
  userId: string,
  h: { name: string; phone?: string; birthDate?: Date },
  db: PrismaClient,
  provider: AuthProvider,
): Promise<HafizLogin> {
  if (!h.phone) return { state: "NO_PHONE" };
  if (!h.birthDate) return { state: "NO_BIRTHDATE" }; // م٤: لا حساب قبل التحقّق من ١٣
  try {
    await ensureLogin(userId, db, provider);
    const url = await createActivationLink(db, { userId, actorId });
    await emitEvent(db, { type: "LOGIN_LINK_ISSUED", subjectType: "User", subjectId: userId, actorId });
    return { state: "CREATED", name: h.name, phone: `+${h.phone}`, url };
  } catch (e) {
    console.error(`[add-hafiz] تعذّر رابط الحافظ: ${e instanceof Error ? e.name : "unknown"}`);
    return { state: "FAILED" };
  }
}
