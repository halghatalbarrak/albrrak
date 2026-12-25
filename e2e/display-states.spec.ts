/** E2E — صفحة شاشة المسجد: جارٍ التحميل، ثمّ تعذّره، ثمّ الشاشات الأربع. ولا إنشاء ولا حذف ولا شرائح. كلّ الطلبات مُزوَّرة. */
import { expect, test } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });

test("تحميلٌ ثمّ تعذّرٌ ثمّ محاولةٌ ناجحة", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name: "مدير تجريبي", roles: ["SUPER_ADMIN"], muddakirStaff: [], student: null } }));
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  let reply: object | null = null;
  await page.route("**/api/admin/display", async (r) => { await held; return reply ? r.fulfill({ json: reply }) : r.fulfill({ status: 500, json: { error: "x" } }); });

  await page.goto("/admin/display");
  const main = page.locator("main, .appshell-main").last();
  await expect(main.locator('[aria-busy="true"]')).toBeVisible();
  await expect(page.getByTestId("now")).toHaveCount(0);

  release();
  await expect(main.getByRole("alert").filter({ hasText: "تعذّر تحميل الصفحة" })).toBeVisible();
  await expect(page.getByTestId("now")).toHaveCount(0);

  reply = { serverNowMs: Date.now(), next: null, now: { show: null, untilMs: Date.now() + 3_600_000 }, images: { images: [], slot: null }, today: [] };
  await main.getByRole("button", { name: "أعد المحاولة" }).click();
  await expect(page.getByTestId("now")).toHaveText("الافتراضيّة");
  for (const name of [/إنشاء/, /حذف/, /مجموعة/, /شريحة/, /موعد/]) await expect(main.getByRole("button", { name })).toHaveCount(0);
  await expect(main.getByRole("alert")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
