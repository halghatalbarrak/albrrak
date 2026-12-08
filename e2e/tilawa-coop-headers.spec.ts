/**
 * §١٣ — COOP/COEP: تتحقّق من أن ترويسات Cross-Origin Isolation
 * مقيَّدةٌ بمسار /admin/muddakir/tilawa/* فقط، ولا تُرسَل لصفحات البيدر
 * أو التقارير أو شاشة العرض (وإلا تعطّلت صور cross-origin من Supabase).
 */
import { test, expect } from "@playwright/test";

test("صفحة البيدر لا تحمل COEP (لا كسر لصور Supabase)", async ({ request }) => {
  const r = await request.get("/admin/market");
  expect(r.headers()["cross-origin-embedder-policy"]).toBeUndefined();
  expect(r.headers()["cross-origin-opener-policy"]).toBeUndefined();
});

test("شاشة العرض لا تحمل COEP", async ({ request }) => {
  const r = await request.get("/display/test-token");
  expect(r.headers()["cross-origin-embedder-policy"]).toBeUndefined();
});

test("لوحة الإدارة الرئيسية لا تحمل COEP", async ({ request }) => {
  const r = await request.get("/admin");
  expect(r.headers()["cross-origin-embedder-policy"]).toBeUndefined();
});

test("صفحة tilawa تحمل COOP/COEP", async ({ request }) => {
  const r = await request.get("/admin/muddakir/tilawa");
  expect(r.headers()["cross-origin-opener-policy"]).toBe("same-origin");
  expect(r.headers()["cross-origin-embedder-policy"]).toBe("require-corp");
});
