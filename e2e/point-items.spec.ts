/** «بنود النقاط» بالتصميم المعتمد: التبويبات وأعدادها، والمفتاح، والنافذة، والحذف بتأكيده. بيانات وهميّة. */
import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block", viewport: { width: 360, height: 780 } });
const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const item = (id: string, nameAr: string, value: number, more: object = {}) => ({ id, nameAr, value, grantSource: "TEACHER", limitCount: null, limitPeriod: "NONE", active: true, eventType: null, ...more });

async function open(page: Page, locale = "ar") {
  const calls: { method: string; url: string; body: unknown }[] = [];
  let items = [
    item("i1", "إتقان الحفظ", 5, { grantSource: "AUTO", eventType: "HIFZ_DONE", limitPeriod: "DAY", limitCount: 1 }),
    item("i2", "مبادرة طيّبة", 3),
    item("i3", "تأخّر عن الحلقة", -2, { grantSource: "ADMIN" }),
    item("i4", "بند قديم", 1, { active: false }),
  ];
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", roles: ["CIRCLE_MANAGER"], muddakirStaff: [] } }));
  await page.route("**/api/admin/economy*", (r) => {
    const method = r.request().method(), url = new URL(r.request().url());
    if (method === "GET") return r.fulfill({ json: { items } });
    const body = r.request().postDataJSON() as { id: string; active: boolean } | null;
    calls.push({ method, url: url.search, body });
    items = method === "DELETE" ? items.filter((i) => i.id !== url.searchParams.get("id")) : items.map((i) => (i.id === body!.id ? { ...i, active: body!.active } : i));
    return r.fulfill({ json: { ok: true } });
  });
  await page.goto("/admin/economy");
  return calls;
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test("ثلاثة تبويبات بأعدادها، ومجموعتان، والسطر باسمه ومصدره وحدّه", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("tab", { name: "الكل 4" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("tab", { name: "كسب 3" })).toBeVisible();
  await expect(page.getByTestId("tabEarn").getByTestId("point-item")).toHaveCount(3);
  await expect(page.getByTestId("tabDeduct").getByTestId("point-item")).toHaveCount(1);
  const first = page.getByTestId("point-item").first();
  await expect(first).toContainText("+5");
  await expect(first).toContainText("تلقائيّ (النظام) — الحفظ: أتقن · 1 / يوميّ");
  await expect(page.getByText("اضغط على البند لتعديله أو حذفه")).toBeVisible();
  await expect(page.getByText("القيمة الموجبة كسبٌ")).toHaveCount(0);
  await fits(page);
  await page.getByRole("tab", { name: "خصم 1" }).click();
  await expect(page.getByTestId("point-item")).toHaveCount(1);
  await expect(page.getByTestId("point-item")).toContainText("−2");
});

test("المفتاح يعطّل البند دون فتحه", async ({ page }) => {
  const calls = await open(page);
  const key = page.getByRole("switch", { name: "تفعيل «مبادرة طيّبة»" });
  await expect(key).toHaveAttribute("aria-checked", "true", { timeout: 10_000 });
  await key.click();
  await expect(key).toHaveAttribute("aria-checked", "false");
  expect(calls).toEqual([{ method: "PATCH", url: "", body: { id: "i2", active: false } }]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("النافذة: كلّ الحقول، والتعديل، والحذف بتأكيده", async ({ page }) => {
  const calls = await open(page);
  await page.getByRole("button", { name: /إتقان الحفظ/ }).click({ timeout: 10_000 });
  const box = page.getByRole("dialog");
  for (const text of ["+5", "تلقائيّ (النظام)", "الحفظ: أتقن", "يوميّ", "مُفعَّل"]) await expect(box).toContainText(text);
  await expect(box.getByRole("link", { name: "تعديل" })).toHaveAttribute("href", "/admin/economy/i1/edit");
  await fits(page);
  page.once("dialog", (d) => { expect(d.message()).toBe("حذف بند «إتقان الحفظ»؟"); void d.dismiss(); });
  await box.getByRole("button", { name: "حذف" }).click();
  expect(calls).toEqual([]);
  page.once("dialog", (d) => void d.accept());
  await box.getByRole("button", { name: "حذف" }).click();
  await expect(page.getByTestId("point-item")).toHaveCount(3);
  expect(calls).toEqual([{ method: "DELETE", url: "?id=i1", body: null }]);
  await expect(box).toHaveCount(0);
});

for (const [locale, tab, hint] of [["en", "Deducted 1", "Tap an item to edit or delete it"], ["ru", "Списание 1", "Нажмите на пункт, чтобы изменить или удалить его"]] as const) {
  test(`الصفحة بلغة ${locale}`, async ({ page }) => {
    await open(page, locale);
    await expect(page.getByRole("tab", { name: tab })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(hint)).toBeVisible();
    await fits(page);
  });
}
