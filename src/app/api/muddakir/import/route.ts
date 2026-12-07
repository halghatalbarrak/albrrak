import { read as xlsxRead, utils as xlsxUtils } from "xlsx";

import { requireMuddakir } from "@/server/muddakir-staff";
import { enrollInMuddakir } from "@/server/muddakir-enrollment";
import { setHafizStartStage } from "@/server/muddakir-stages";
import { setLegacyPosition, assertMinAge13, findStudentIdByPhone, checkSupervisorCapacity } from "@/server/muddakir-legacy";
import { errorResponse } from "@/server/http";
import { verr } from "@/server/errors";

interface RawRow { [k: string]: unknown }

interface ImportResult {
  row: number;
  name: string;
  status: "ok" | "skipped";
  reason?: string;
}

// يقبل العناوين العربية (القالب الرسميّ) أو الإنجليزية (للتوافق)
function col(raw: RawRow, ar: string, en: string): unknown {
  return raw[ar] ?? raw[en];
}

function parseRow(raw: RawRow) {
  const name = typeof col(raw, "الاسم", "name") === "string" ? (col(raw, "الاسم", "name") as string).trim() : "";
  const rawPhone = col(raw, "الجوال", "phone");
  const phone = typeof rawPhone === "string" ? rawPhone.trim() : typeof rawPhone === "number" ? String(rawPhone) : undefined;
  const rawTrack = col(raw, "المسار", "track");
  const track = [1, 2, 3].includes(Number(rawTrack)) ? (Number(rawTrack) as 1|2|3) : (1 as 1|2|3);
  const rawSup = col(raw, "معرّف_المشرف", "supervisorId");
  const supervisorId = typeof rawSup === "string" && rawSup.trim() ? rawSup.trim() : undefined;
  const rawStage = col(raw, "المرحلة", "stage");
  const stage = Number.isInteger(Number(rawStage)) && Number(rawStage) >= 1 && Number(rawStage) <= 6 ? Number(rawStage) : 1;
  const rawPage = col(raw, "الصفحة", "startPage");
  const startPage = Number.isInteger(Number(rawPage)) && Number(rawPage) >= 1 && Number(rawPage) <= 604 ? Number(rawPage) : undefined;
  let birthDate: Date | undefined;
  const rawBirth = col(raw, "تاريخ_الميلاد", "birthDate");
  if (rawBirth) {
    const d = new Date(String(rawBirth));
    if (!isNaN(d.getTime())) birthDate = d;
  }
  return { name, phone, birthDate, track, supervisorId, stage, startPage };
}

async function validateRow(row: ReturnType<typeof parseRow>): Promise<string | null> {
  if (!row.name) return "الاسم مطلوب";
  if (row.birthDate) {
    try { assertMinAge13(row.birthDate); } catch { return "العمر أقل من ١٣ سنة"; }
  }
  if (row.phone && !/^966\d{9}$/.test(row.phone)) return "الجوال غير صالح (يبدأ بـ966 + ٩ أرقام)";
  if (row.supervisorId) {
    const capErr = await checkSupervisorCapacity(row.supervisorId);
    if (capErr) return capErr;
  }
  return null;
}

// POST /api/muddakir/import — استيراد حفّاظ من ملف Excel (للمدير فقط).
// لا يُحفظ الملف. لا تُطبع الأسماء في السجلات.
export async function POST(req: Request) {
  try {
    const actor = await requireMuddakir(req, "view");
    if (!actor.caps.manage) throw verr("importFileRequired");
    const form = await req.formData().catch(() => null);
    if (!form) throw verr("importFileRequired");
    const file = form.get("file");
    if (!(file instanceof File)) throw verr("importFileRequired");
    if (file.size > 1_048_576) throw verr("importFileTooLarge");
    const buf = await file.arrayBuffer();
    // xlsx يقرأ xlsx/xls/csv تلقائياً؛ CSV يجب أن يكون UTF-8 (مع BOM أو بدونه)
    const wb = xlsxRead(new Uint8Array(buf), { type: "array", cellDates: true, codepage: 65001 });
    const ws = wb.Sheets[wb.SheetNames[0]];
    if (!ws) throw verr("importFileRequired");
    const rows = xlsxUtils.sheet_to_json<RawRow>(ws, { defval: "" });
    if (!rows.length) throw verr("importNoValidRows");

    const results: ImportResult[] = [];
    let saved = 0;

    for (let i = 0; i < rows.length; i++) {
      const raw = rows[i];
      const parsed = parseRow(raw);
      const err = await validateRow(parsed);
      if (err) {
        results.push({ row: i + 2, name: "−", status: "skipped", reason: err });
        continue;
      }
      try {
        const studentId = parsed.phone ? await findStudentIdByPhone(parsed.phone) : null;
        if (!studentId) {
          results.push({ row: i + 2, name: "−", status: "skipped", reason: "المستخدم غير موجود — أنشئه أوّلاً" });
          continue;
        }
        await enrollInMuddakir({ studentId, actorId: actor.id, track: parsed.track, supervisorId: parsed.supervisorId });
        if (parsed.stage > 1) await setHafizStartStage({ studentId, stage: parsed.stage, actorId: actor.id });
        if (parsed.startPage) await setLegacyPosition({ studentId, page: parsed.startPage, actorId: actor.id });
        saved++;
        results.push({ row: i + 2, name: "✓", status: "ok" });
      } catch (e) {
        results.push({ row: i + 2, name: "−", status: "skipped", reason: e instanceof Error ? e.message : String(e) });
      }
    }

    return Response.json({ saved, skipped: results.filter((r) => r.status === "skipped").length, results });
  } catch (e) {
    return errorResponse(e);
  }
}
