/**
 * E2E — توجيه الدخول بحسب الدور (homeFor)
 * يتحقّق من أنّ كل دور يُوجَّه إلى صفحته الصحيحة عند زيارة «/».
 * الصفحات الوجهة تُزوَّر جميع استدعاءاتها بـ {} لتفادي فشل التحميل.
 */
import { test, expect, type Page } from "@playwright/test";

function makeSession(userId: string) {
  return JSON.stringify({
    access_token:
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
    refresh_token: "mock",
    expires_at: 9999999999,
    token_type: "bearer",
    user: { id: userId, email: "test@test.com", role: "authenticated" },
  });
}

async function setupAndVisitRoot(page: Page, roles: string[], muddakirStaff?: string[]) {
  const session = makeSession("user-1");
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, session);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) =>
    r.fulfill({
      json: {
        name: "مستخدم",
        userId: "user-1",
        roles,
        muddakirStaff: muddakirStaff ?? [],
      },
    }),
  );
  // زوّر كل طلبات API الأخرى بـ {} لتفادي أخطاء الصفحات الوجهة
  await page.route("**/api/**", (r) =>
    r.request().url().includes("/api/me") ? r.continue() : r.fulfill({ json: {} }),
  );
  await page.goto("/");
}

test("SUPER_ADMIN يذهب إلى /admin/report", async ({ page }) => {
  await setupAndVisitRoot(page, ["SUPER_ADMIN"]);
  await page.waitForURL("**/admin/report**", { timeout: 8000 });
  expect(page.url()).toContain("/admin/report");
});

test("CIRCLE_MANAGER يذهب إلى /admin/report", async ({ page }) => {
  await setupAndVisitRoot(page, ["CIRCLE_MANAGER"]);
  await page.waitForURL("**/admin/report**", { timeout: 8000 });
  expect(page.url()).toContain("/admin/report");
});

test("TEACHER يذهب إلى /admin/unified", async ({ page }) => {
  await setupAndVisitRoot(page, ["TEACHER"]);
  await page.waitForURL("**/admin/unified**", { timeout: 8000 });
  expect(page.url()).toContain("/admin/unified");
});

test("GUARDIAN يذهب إلى /guardian", async ({ page }) => {
  await setupAndVisitRoot(page, ["GUARDIAN"]);
  await page.waitForURL("**/guardian**", { timeout: 8000 });
  expect(page.url()).toContain("/guardian");
});

test("STUDENT يذهب إلى /me", async ({ page }) => {
  await setupAndVisitRoot(page, ["STUDENT"]);
  await page.waitForURL("**/me**", { timeout: 8000 });
  expect(page.url()).toContain("/me");
});

test("MUDDAKIR_HAFIZ يذهب إلى /muddakir", async ({ page }) => {
  await setupAndVisitRoot(page, ["MUDDAKIR_HAFIZ"]);
  await page.waitForURL("**/muddakir**", { timeout: 8000 });
  expect(page.url()).toContain("/muddakir");
});

test("DONOR يذهب إلى /admin/donor", async ({ page }) => {
  await setupAndVisitRoot(page, ["DONOR"]);
  await page.waitForURL("**/admin/donor**", { timeout: 8000 });
  expect(page.url()).toContain("/admin/donor");
});

test("مشرف مدّكر (بلا دورٍ عامّ) يذهب إلى /muddakir/supervisor", async ({ page }) => {
  await setupAndVisitRoot(page, [], ["SUPERVISOR"]);
  await page.waitForURL("**/muddakir/supervisor**", { timeout: 8000 });
  expect(page.url()).toContain("/muddakir/supervisor");
});
