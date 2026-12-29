import { serverText } from "@/i18n/server";
import { toLatinDigits } from "@/lib/digits";
import { read as xlsxRead, utils as xlsxUtils } from "xlsx";

import { requireMuddakir } from "@/server/muddakir-staff";
import { enrollInMuddakir } from "@/server/muddakir-enrollment";
import { setStartPosition } from "@/server/muddakir-position";
import { endTrial } from "@/server/muddakir-trial-period";
import { assertMinAge13, findStudentIdByPhone, checkSupervisorCapacity } from "@/server/muddakir-legacy";
import { errorResponse, errorText } from "@/server/http";
import { verr } from "@/server/errors";

interface RawRow { [k: string]: unknown }

interface ImportResult {
  row: number;
  name: string;
  status: "ok" | "skipped";
  reason?: string;
}

// فارغٌ = «من البقرة».
const FROM_NAS = ["من الناس", "from An-Nas", "от Ан-Нас"];
const DIRECTIONS = ["من البقرة", "from Al-Baqarah", "от Аль-Бакара", ...FROM_NAS];

// يقبل العناوين العربية (القالب الرسميّ) أو الإنجليزية (للتوافق)
function col(raw: RawRow, ar: string, en: string): unknown {
  const v = raw[ar] ?? raw[en];
  return typeof v === "string" ? toLatinDigits(v) : v;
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
  const stage = Number.isInteger(Number(rawStage)) && Number(rawStage) >= 1 && Number(rawStage) <= 6 ? Number(rawStage) : undefined;
  const rawPage = col(raw, "الصفحة", "startPage");
  const startPage = Number.isInteger(Number(rawPage)) && Number(rawPage) >= 1 && Number(rawPage) <= 604 ? Number(rawPage) : undefined;
  let birthDate: Date | undefined;
  const rawBirth = col(raw, "تاريخ_الميلاد", "birthDate");
  if (rawBirth) {
    const d = new Date(String(rawBirth));
    if (!isNaN(d.getTime())) birthDate = d;
  }
  const direction = String(col(raw, "الاتجاه", "direction") ?? "").trim();
  return { name, phone, birthDate, track, supervisorId, stage, startPage, direction };
}

async function validateRow(row: ReturnType<typeof parseRow>): Promise<string | null> {
  if (!row.name) return "importNameRequired";
  if (row.birthDate) {
    try { assertMinAge13(row.birthDate); } catch { return "importUnder13"; }
  }
  if (row.direction && !DIRECTIONS.includes(row.direction)) return "importDirection";
  if (row.phone && !/^966\d{9}$/.test(row.phone)) return "importPhone";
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

    const t = await serverText();
    const results: ImportResult[] = [];
    let saved = 0;

    for (let i = 0; i < rows.length; i++) {
      const raw = rows[i];
      const parsed = parseRow(raw);
      const err = await validateRow(parsed);
      if (err) {
        results.push({ row: i + 2, name: "−", status: "skipped", reason: t(err) });
        continue;
      }
      try {
        const studentId = parsed.phone ? await findStudentIdByPhone(parsed.phone) : null;
        if (!studentId) {
          results.push({ row: i + 2, name: "−", status: "skipped", reason: t("importNoUser") });
          continue;
        }
        await enrollInMuddakir({ studentId, actorId: actor.id, track: parsed.track, supervisorId: parsed.supervisorId });
        if ((parsed.stage ?? 1) > 1 || (parsed.startPage ?? 1) > 1) await endTrial(studentId, actor.id); // حافظٌ قديم، ليس مستجدّاً
        await setStartPosition({ studentId, actorId: actor.id, fromNas: FROM_NAS.includes(parsed.direction), stage: parsed.stage, page: parsed.startPage });
        saved++;
        results.push({ row: i + 2, name: "✓", status: "ok" });
      } catch (e) {
        results.push({ row: i + 2, name: "−", status: "skipped", reason: await errorText(e) });
      }
    }

    return Response.json({ saved, skipped: results.filter((r) => r.status === "skipped").length, results });
  } catch (e) {
    return errorResponse(e);
  }
}
