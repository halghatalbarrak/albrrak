import { utils as xlsxUtils, write as xlsxWrite } from "xlsx";

import { requireMuddakir } from "@/server/muddakir-staff";
import { errorResponse } from "@/server/http";

// GET /api/muddakir/import/template — قالب xlsx للاستيراد الجماعيّ (عناوين عربية + مثال).
// العناوين تطابق parseRow في route.ts الوالد.
const HEADERS = ["الاسم", "الجوال", "تاريخ_الميلاد", "المسار", "معرّف_المشرف", "المرحلة", "الصفحة", "الاتجاه"];
const EXAMPLE  = ["أحمد محمد", "966501234567", "2005-01-15", "1", "supervisor-id-here", "3", "250", "من البقرة"];

export async function GET(req: Request) {
  try {
    await requireMuddakir(req, "view");
    const ws = xlsxUtils.aoa_to_sheet([HEADERS, EXAMPLE]);
    const wb = xlsxUtils.book_new();
    xlsxUtils.book_append_sheet(wb, ws, "الحفّاظ");
    const rawBuf: Buffer = xlsxWrite(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const buf = new Uint8Array(rawBuf);
    return new Response(buf, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="muddakir-import.xlsx"; filename*=UTF-8\'\'muddakir-import.xlsx',
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
