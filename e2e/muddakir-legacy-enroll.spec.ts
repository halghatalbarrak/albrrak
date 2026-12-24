/**
 * E2E — ج-١٥: إدخال حفّاظ مُدَّكِر القدامى
 *
 * ثلاثة سيناريوهات تمرّ بالخادم والقاعدة الحقيقيين (لا mock للـAPI):
 * (أ) المدير يُلحق حافظاً بموضع (المرحلة ٣، صفحة ٢٥٠) ← الموضع يُطبَّق فعلاً والمرحلة تُحسب منه.
 * (ب) المدير يرفع xlsx فيه ٣ صفوف (أحدها ميلاد 2015) ← الخادم يُرجع saved=2, skipped=1.
 * (ج) المشرف يحاول set-position على حافظٍ مقفول ← 403؛ المدير يفعله ← 202 (طلب معلّق).
 *
 * المصادقة: JWT HS256 بـSUPABASE_JWT_SECRET («placeholder-for-e2e» في CI).
 * البذر: e2e/seed-db.mjs (يُشغَّل قبل هذه الاختبارات في CI).
 */
import { test, expect } from "@playwright/test";
import { SignJWT } from "jose";
import { utils as xlsxUtils, write as xlsxWrite } from "xlsx";

// ─── ثوابت معرّفات البذر (تطابق seed-db.mjs) ───────────────────────────────
const MGR_AUTH = "e2e-mgr-auth-fixed";
const SUP_AUTH = "e2e-sup-auth-fixed";
const S1_STU   = "e2e-stu-s1";   // طالب غير ملتحق — اختبار (أ)
const S3_STU   = "e2e-stu-s3";   // طالب مقفول — اختبار (ج)
const PHONE_S4 = "966500000004"; // للاستيراد — صفّ أوّل صالح
const PHONE_S5 = "966500000005"; // للاستيراد — صفّ ثالث صالح

// ─── بناء JWT HS256 ─────────────────────────────────────────────────────────
const E2E_SECRET = process.env.SUPABASE_JWT_SECRET ?? "placeholder-for-e2e";

async function makeJwt(authId: string): Promise<string> {
  const secret = new TextEncoder().encode(E2E_SECRET);
  return new SignJWT({ sub: authId, role: "authenticated" })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("2h")
    .sign(secret);
}

function bearer(jwt: string) {
  return { authorization: `Bearer ${jwt}`, "content-type": "application/json" };
}

// ─── (أ) إلحاق بالمرحلة ٣ وصفحة ٢٥٠ ← يُسجَّل في القاعدة ──────────────────

test("(أ) إلحاق حافظٍ قديم — المرحلة ٣ والصفحة ٢٥٠ تُطبَّقان", async ({ request }) => {
  const jwt = await makeJwt(MGR_AUTH);
  const h = bearer(jwt);

  // إلحاق
  const enroll = await request.post("/api/muddakir", { headers: h, data: { action: "enroll", studentId: S1_STU } });
  expect([200, 201]).toContain(enroll.status());

  // تعيين المرحلة
  const stage = await request.post("/api/muddakir", { headers: h, data: { action: "set-start-stage", studentId: S1_STU, stage: 3 } });
  expect(stage.status()).toBe(200);

  // تعيين الصفحة (قبل القفل — مباشر)
  const pos = await request.post("/api/muddakir", { headers: h, data: { action: "set-position", studentId: S1_STU, page: 250 } });
  expect(pos.status()).toBe(200);
  const posBody = await pos.json() as { executed?: boolean };
  expect(posBody.executed).toBe(true);

  // التحقّق: قراءة القائمة وإيجاد الحافظ
  const list = await request.get("/api/muddakir", { headers: { authorization: `Bearer ${jwt}` } });
  expect(list.status()).toBe(200);
  const body = await list.json() as { hafiz?: { studentId: string; stage: number }[] };
  const hafiz = (body.hafiz ?? []).find((h2) => h2.studentId === S1_STU);
  expect(hafiz?.stage).toBe(3);
  const applied = await request.get(`/api/muddakir/position?studentId=${S1_STU}`, { headers: { authorization: `Bearer ${jwt}` } });
  expect(((await applied.json()) as { page: number }).page).toBe(250);
});

// ─── (ب) استيراد xlsx — صفّ عمره ١٢ يُرفَض ─────────────────────────────────

test("(ب) استيراد ٣ صفوف xlsx — صفٌّ بميلاد 2015 يُرفَض بسبب العمر", async ({ request }) => {
  const jwt = await makeJwt(MGR_AUTH);

  // بناء ملف xlsx بالعناوين العربية (تطابق parseRow)
  const rows = [
    ["الاسم",   "الجوال",    "تاريخ_الميلاد", "المسار", "معرّف_المشرف", "المرحلة", "الصفحة"],
    ["حافظ-أ",  PHONE_S4,    "2003-01-01",    "1",      "",             "1",       ""],
    ["صغير",    "966500000099", "2015-06-01",  "1",      "",             "1",       ""],
    ["حافظ-ب",  PHONE_S5,    "2000-01-01",    "1",      "",             "1",       ""],
  ];
  const ws = xlsxUtils.aoa_to_sheet(rows);
  const wb = xlsxUtils.book_new();
  xlsxUtils.book_append_sheet(wb, ws, "الحفّاظ");
  const buf: Buffer = xlsxWrite(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;

  // رفع الملف
  const res = await request.post("/api/muddakir/import", {
    headers: { authorization: `Bearer ${jwt}` },
    multipart: { file: { name: "test.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: buf } },
  });

  expect(res.status()).toBe(200);
  const body = await res.json() as { saved: number; skipped: number; results: { status: string; reason?: string }[] };
  expect(body.skipped).toBe(1);
  const rejected = body.results.find((r) => r.status === "skipped");
  expect(rejected?.reason).toMatch(/١٣/);
});

// ─── (ج) قفل الموضع: المشرف → 403، المدير → 202 ────────────────────────────

test("(ج) المشرف يُرفَض بعد قفل الموضع، والمدير ينشئ طلباً (202)", async ({ request }) => {
  const mgrJwt = await makeJwt(MGR_AUTH);
  const supJwt = await makeJwt(SUP_AUTH);

  // المشرف يحاول التعديل بعد القفل → يجب 403
  const supRes = await request.post("/api/muddakir", {
    headers: bearer(supJwt),
    data: { action: "set-position", studentId: S3_STU, page: 200 },
  });
  expect(supRes.status()).toBe(403);

  // المدير يحاول التعديل بعد القفل → يجب 202 (طلب معلّق)
  const mgrRes = await request.post("/api/muddakir", {
    headers: bearer(mgrJwt),
    data: { action: "set-position", studentId: S3_STU, page: 200 },
  });
  expect(mgrRes.status()).toBe(202);
  const mgrBody = await mgrRes.json() as { executed: boolean; requestId?: string };
  expect(mgrBody.executed).toBe(false);
  expect(typeof mgrBody.requestId).toBe("string");
});
