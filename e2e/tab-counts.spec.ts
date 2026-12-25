/** E2E — عدد ما في كلّ تبويب، وشارة المنتظر، والتحديث بعد الإجراء. كلّ الطلبات مُزوَّرة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });

async function login(page: Page, counts: () => object | null, locale = "ar") {
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name: "مدير تجريبي", roles: ["SUPER_ADMIN"], muddakirStaff: [], student: null } }));
  await page.route("**/api/admin/students?mode=*", (r) => r.fulfill({ json: { students: [] } }));
  await page.route("**/api/admin/circles", (r) => r.fulfill({ json: { circles: [] } }));
  await page.route("**/api/nav-counts?*", (r) => { const c = counts(); return c ? r.fulfill({ json: { counts: c } }) : r.fulfill({ status: 500, json: {} }); });
}
const tab = (page: Page, href: string) => page.locator(`.appshell-tabs a[href="${href}"]`);

test("القوائم بعددها، والمنتظر بشارة، والإضافة بلا عدد؛ ويتحدّث بعد الإجراء", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  let pending = 3;
  await login(page, () => ({ "/admin/students": { n: 132 }, "/admin/applications": { pending }, "/admin/approvals": { pending: 0 } }));
  await page.goto("/admin/students");
  await expect(tab(page, "/admin/students").getByTestId("tab-count")).toHaveText("132", { timeout: 10_000 });
  await expect(tab(page, "/admin/applications").getByTestId("tab-pending")).toHaveText("3");
  await expect(tab(page, "/admin/approvals").getByTestId("tab-pending")).toHaveCount(0);
  await expect(tab(page, "/admin/approvals").getByTestId("tab-count")).toHaveText("0");
  await expect(tab(page, "/admin/students/new").locator("[data-testid]")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // أيّ حفظٍ ناجح في الصفحة يحدّث الأعداد.
  await page.route("**/api/applications/x/accept", (r) => r.fulfill({ json: { ok: true } }));
  pending = 2;
  await page.evaluate(() => fetch("/api/applications/x/accept", { method: "POST" }));
  await expect(tab(page, "/admin/applications").getByTestId("tab-pending")).toHaveText("2");
});

test("تعذّر العدد لا يمسّ الصفحة ولا التبويبات", async ({ page }) => {
  await login(page, () => null, "ru");
  await page.goto("/admin/students");
  await expect(tab(page, "/admin/applications")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".appshell-tabs [data-testid]")).toHaveCount(0);
});
