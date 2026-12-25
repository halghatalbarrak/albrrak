import { Gender } from "@prisma/client";
import { type ApplicationInput } from "./application";
import { computeAge } from "./age-policy";
import { verr } from "./errors";

function str(v: unknown, field: string): string {
  if (typeof v !== "string" || v.trim() === "") {
    throw verr("fieldRequiredOrInvalid", field);
  }
  return v.trim();
}

function optStr(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

function gender(v: unknown): Gender {
  if (v === Gender.MALE || v === Gender.FEMALE) return v;
  throw verr("genderInvalidField");
}

/** يجرّد الجوال إلى أرقامه — بها يقع التصادم فعليًّا (البريد الاصطناعي يجرّد \D). */
function digits(phone: string): string {
  return phone.replace(/\D/g, "");
}

/**
 * يتحقّق من جسم نموذج القيد العام ويحوّله إلى ApplicationInput، أو يرمي ValidationError.
 * asOf يُحقن في الاختبار؛ الافتراض «الآن» (شرط جوال ١٣+ محسوبٌ من العمر لا مُدخَل).
 */
export function parseApplicationInput(
  body: unknown,
  asOf: Date = new Date(),
): ApplicationInput {
  if (typeof body !== "object" || body === null) {
    throw verr("invalidRequestBody");
  }
  const b = body as Record<string, unknown>;

  const birthMs = Date.parse(str(b.birthDate, "birthDate"));
  if (Number.isNaN(birthMs)) {
    throw verr("invalidBirthDate");
  }
  const birthDate = new Date(birthMs);
  const age = computeAge(birthDate, asOf);

  let priorHifzJuz: number | null = null;
  if (b.priorHifzJuz !== undefined && b.priorHifzJuz !== null && b.priorHifzJuz !== "") {
    const n = Number(b.priorHifzJuz);
    if (!Number.isInteger(n) || n < 0 || n > 30) {
      throw verr("hifzJuzInvalid");
    }
    priorHifzJuz = n;
  }

  const guardianPhone = str(b.guardianPhone, "guardianPhone");
  const studentPhone = optStr(b.studentPhone);
  const emergencyPhone = str(b.emergencyPhone, "emergencyPhone");

  // بريد الولي — اختياريّ (الفكرة ٩)، وإن وُجد فبصيغةٍ صالحة.
  const guardianEmail = optStr(b.guardianEmail);
  if (guardianEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(guardianEmail)) {
    throw verr("guardianEmailInvalid");
  }

  // جوال الطالب: اختياري لمن دون ١٣، إلزامي لمن بلغها (فهو شرط الحساب — §٤/م٤).
  if (age >= 13 && !studentPhone) {
    throw verr("teenPhoneMandatory");
  }

  // جوال الطالب ≠ جوال الولي — وإلا اصطدم بحساب الولي (بريدٌ اصطناعيّ واحد) فسقط القبول.
  if (studentPhone && digits(studentPhone) === digits(guardianPhone)) {
    throw verr("studentPhoneNotGuardian");
  }

  // جوال الطوارئ ≠ جوال الولي — فلا نفع لجهةٍ تُطلَب حين لا يردّ الولي وهي جواله نفسه.
  if (digits(emergencyPhone) === digits(guardianPhone)) {
    throw verr("emergencyPhoneNotGuardian");
  }

  return {
    nameAsInId: str(b.nameAsInId, "nameAsInId"),
    nationalId: str(b.nationalId, "nationalId"),
    nationalityId: str(b.nationalityId, "nationalityId"),
    birthDate,
    gender: gender(b.gender),
    schoolStageId: optStr(b.schoolStageId),
    guardianPhone,
    guardianEmail,
    guardianGender: gender(b.guardianGender),
    guardianRelationId: str(b.guardianRelationId, "guardianRelationId"),
    studentPhone,
    emergencyName: str(b.emergencyName, "emergencyName"),
    emergencyPhone,
    emergencyRelationId: str(b.emergencyRelationId, "emergencyRelationId"),
    priorHifzJuz,
    priorHifzNotes: optStr(b.priorHifzNotes),
    preferredCircleId: optStr(b.preferredCircleId),
  };
}
