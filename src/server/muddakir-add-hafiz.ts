import { Gender, Role, StudentState, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { enrollInMuddakir } from "./muddakir-enrollment";
import { setHafizStartStage } from "./muddakir-stages";
import { assertMinAge13, checkPhoneUnique, setLegacyPosition } from "./muddakir-legacy";
import { verr } from "./errors";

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
}

export interface AddHafizResult {
  studentId: string;
  userId: string;
}

/** ينشئ حافظاً جديداً مع ملفّ مُدّكِر — المدير فقط. */
export async function addHafizToMuddakir(
  actorId: string,
  input: AddHafizInput,
  db: PrismaClient = prisma,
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
      : 1;
  const startPage =
    typeof input.startPage === "number" && Number.isInteger(input.startPage) && input.startPage >= 1 && input.startPage <= 604
      ? input.startPage
      : undefined;
  const supervisorId = input.supervisorId?.trim() || undefined;
  const track = ([1, 2, 3] as number[]).includes(input.track ?? 0) ? (input.track as 1 | 2 | 3) : 1;

  const { studentId, userId } = await db.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        nameAsInId: name,
        birthDate: birthDate ?? null,
        gender,
        phone: phone ?? null,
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

  if (isLegacy && stage > 1) await setHafizStartStage({ studentId, stage, actorId }, db);
  if (isLegacy && startPage) await setLegacyPosition({ studentId, page: startPage, actorId }, db);

  return { studentId, userId };
}
