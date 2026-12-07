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

function parseRow(raw: RawRow) {
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const phone = typeof raw.phone === "string" ? raw.phone.trim() : undefined;
  const track = [1, 2, 3].includes(Number(raw.track)) ? (Number(raw.track) as 1|2|3) : (1 as 1|2|3);
  const supervisorId = typeof raw.supervisorId === "string" && raw.supervisorId.trim() ? raw.supervisorId.trim() : undefined;
  const stage = Number.isInteger(Number(raw.stage)) && Number(raw.stage) >= 1 && Number(raw.stage) <= 6 ? Number(raw.stage) : 1;
  const startPage = Number.isInteger(Number(raw.startPage)) && Number(raw.startPage) >= 1 && Number(raw.startPage) <= 604 ? Number(raw.startPage) : undefined;
  let birthDate: Date | undefined;
  if (raw.birthDate) {
    const d = new Date(String(raw.birthDate));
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
    const wb = xlsxRead(new Uint8Array(buf), { type: "array", cellDates: true });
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
