/** E2E — «واقع النقاط»: تقريرٌ للإدارة من صفحة «بنود النقاط». كلّ الطلبات مُزوَّرة والأسماء تجريبيّة. */
import { test, expect } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });
const stats = (x: object = {}) => ({ days: 640, average: 12.4, median: 11, best: 41, reachedStudents: 17, reachedTimes: 52, ...x });
const DATA = {
  target: 22, recent: stats(), all: stats({ days: 2100, average: 11.8 }),
  top: Array.from({ length: 10 }, (_, i) => ({ name: `طالب تجريبي ${i + 1}`, balance: 2400 - i * 130, since: `2026-0${(i % 6) + 2}-10` })),
  months: [{ from: "2026-12-11", granted: 5200, left: 4900 }, { from: "2026-11-11", granted: 8100, left: 6000 }, { from: "2026-10-12", granted: 7600, left: 3100 }],
  items: [{ name: "بند تجريبي أوّل", value: 10, active: true, times: 412 }, { name: "بند تجريبي ثانٍ", value: -5, active: true, times: 38 }, { name: "بند تجريبي موقوف", value: 3, active: false, times: 0 }],
};

for (const locale of ["ar", "ru"])
  test(`التقرير على 360 (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
    await page.addInitScript((session) => {
      const orig = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key); };
    }, SESSION);
    await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
    await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
    await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name: "مدير تجريبي", roles: ["SUPER_ADMIN"], muddakirStaff: [], student: null } }));
    await page.route("**/api/admin/economy", (r) => r.fulfill({ json: { items: [] } }));
    await page.route("**/api/admin/economy/report", (r) => r.fulfill({ json: DATA }));
    await page.goto("/admin/economy");
    await page.getByTestId("open-reality").click({ timeout: 10_000 });
    await expect(page.getByTestId("real-days")).toContainText(/12[.,]4/);
    await expect(page.getByTestId("real-days")).toContainText("52");
    await expect(page.getByTestId("real-top").getByRole("row")).toHaveCount(11);
    await expect(page.getByTestId("real-months").getByRole("row").nth(1)).toContainText(/4[,\s]900/);
    await expect(page.getByTestId("real-items").getByRole("row").nth(1)).toContainText("412");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/real-${locale}.png`, fullPage: true });
  });
