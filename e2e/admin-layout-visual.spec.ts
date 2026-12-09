/**
 * ج-١٧أ — اختبار بصريّ لتنسيق صفحات الإدارة.
 * يلتقط لقطات عند عروض 390 / 768 / 1024 / 1440px بعد تسجيل الدخول الوهميّ.
 */
import { test, expect, type Page } from "@playwright/test";

const VIEWPORTS = [
  { name: "mobile-390",  width: 390,  height: 844 },
  { name: "tablet-768", width: 768,  height: 1024 },
  { name: "desktop-1024", width: 1024, height: 768 },
  { name: "desktop-1440", width: 1440, height: 900 },
];

function makeSession(userId: string) {
  return JSON.stringify({
    access_token:
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
    refresh_token: "mock",
    expires_at: 9999999999,
    token_type: "bearer",
    user: { id: userId, email: "admin@test.com", role: "authenticated" },
  });
}

async function injectSession(page: Page, sessionJson: string) {
  await page.addInitScript((s: string) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, sessionJson);
}

const PAGES = [
  { slug: "users",    path: "/admin/users" },
  { slug: "students", path: "/admin/students" },
];

for (const pg of PAGES) {
  for (const vp of VIEWPORTS) {
    test(`layout ${pg.slug} @ ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const session = makeSession("user-admin-1");
      await injectSession(page, session);

      await page.goto(pg.path, { waitUntil: "networkidle" });

      // انتظر استقرار الصفحة
      await page.waitForSelector(".dtable-wrap, .dtable-card, h1", { timeout: 15_000 }).catch(() => { /* قد تكون فارغة */ });
      await page.waitForTimeout(500);

      // تحقّق: لا تمرير أفقيّ
      const bodyScrollWidth = await page.evaluate(() => document.body.scrollWidth);
      const viewportWidth = await page.evaluate(() => window.innerWidth);
      expect(bodyScrollWidth, "لا تمرير أفقيّ").toBeLessThanOrEqual(viewportWidth + 1);

      // احفظ لقطة كـ artifact (بدون مقارنة baselines)
      await page.screenshot({ path: `test-results/layout-${pg.slug}-${vp.name}.png`, fullPage: false });
    });
  }
}
