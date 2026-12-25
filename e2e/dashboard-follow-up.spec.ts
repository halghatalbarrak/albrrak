/**
 * E2E — لوحة عمل المدير: «يحتاجون متابعة».
 *
 * الطلبات مُزوَّرة (page.route) — لا اتّصال بقاعدة بيانات.
 * الاختبارات الحقيقيّة لمنطق الغياب والمقطع المتكرّر:
 *   src/server/__tests__/dashboard.test.ts (يعمل على Postgres في CI).
 */
import { test, expect } from "@playwright/test";

const mockSession = {
  access_token: "mock-token",
  user: { id: "user-admin" },
};

const mockDashboard = {
  donorMode: false,
  todayIso: "2026-11-23",
  followUp: [
    {
      studentId: "s-absent",
      userId: "u-absent",
      name: "أحمد الغائب",
      reasons: ["ABSENT_CONSECUTIVE"],
      circleId: "c1",
      circleName: "حلقة الفجر",
      teacherName: "أبو محمد",
    },
    {
      studentId: "s-repeated",
      userId: "u-repeated",
      name: "خالد المتكرّر",
      reasons: ["REPEATED_SECTION"],
      circleId: "c1",
      circleName: "حلقة الفجر",
      teacherName: "أبو محمد",
    },
  ],
  todayCircles: [
    {
      circleId: "c1",
      circleName: "حلقة الفجر",
      teacherName: "أبو محمد",
      teacherUserId: "t1",
      present: 5,
      total: 8,
      recited: 3,
      notRecited: 2,
      opened: true,
    },
  ],
  students: [],
  circleComparison: [],
  charts: [],
};

function setupMocks(page: import("@playwright/test").Page) {
  page.route("**/auth/v1/token*", async (route) => {
    await route.fulfill({ json: { access_token: "mock-token", token_type: "bearer", expires_in: 3600 } });
  });
  page.route("**/rest/v1/users*", async (route) => {
    await route.fulfill({ json: [] });
  });
  // Supabase auth session
  page.route("**/auth/v1/user*", async (route) => {
    await route.fulfill({ json: { id: "user-admin", email: "admin@test.com" } });
  });
  // useMe / /api/me
  page.route("**/api/me*", async (route) => {
    await route.fulfill({
      json: { id: "user-admin", name: "المدير", roles: ["SUPER_ADMIN"], isActive: true },
    });
  });
  // dashboard data
  page.route("**/api/admin/dashboard*", async (route) => {
    await route.fulfill({ json: mockDashboard });
  });
  // Supabase getSession via Storage mock
  page.addInitScript(() => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) {
        return JSON.stringify({
          access_token: "mock-token",
          refresh_token: "mock-refresh",
          user: { id: "user-admin", email: "admin@test.com" },
          expires_at: Date.now() / 1000 + 3600,
        });
      }
      return orig.call(this, key);
    };
  });
}

test("لوحة العمل — طالب غائب ومقطع متكرّر يظهران بأسمائهما في يحتاجون متابعة", async ({ page }) => {
  setupMocks(page);
  await page.goto("/admin/analytics");

  // انتظار المحتوى
  await page.waitForSelector("[data-testid='dashboard-content']", { timeout: 15000 });

  // يظهر قسم المتابعة
  await expect(page.locator("[data-testid='followup-section']")).toBeVisible();

  // يظهر اسم الطالب الغائب مع سبب الغياب
  await expect(page.getByTestId("followup-name").filter({ hasText: "أحمد الغائب" })).toBeVisible();
  await expect(page.getByTestId("reason-ABSENT_CONSECUTIVE")).toBeVisible();

  // يظهر اسم الطالب بالمقطع المتكرّر مع سببه
  await expect(page.getByTestId("followup-name").filter({ hasText: "خالد المتكرّر" })).toBeVisible();
  await expect(page.getByTestId("reason-REPEATED_SECTION")).toBeVisible();
});

test("لوحة العمل — 360 بكسل: القسم قابل للقراءة على الجوّال", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  setupMocks(page);
  await page.goto("/admin/analytics");

  await page.waitForSelector("[data-testid='dashboard-content']", { timeout: 15000 });
  await expect(page.locator("[data-testid='followup-section']")).toBeVisible();

  // تحقّق أنّ الأسماء تظهر (لا تختفي)
  await expect(page.getByTestId("followup-name").first()).toBeVisible();
});

const PROFILE = {
  joinedOn: "2026-02-01", circleName: "حلقة الفجر", teachers: ["أبو محمد"], program: "MARAQI", trackName: null, position: { surah: 2, ayah: 141 }, lesson: null, points: 120,
  notes: [], badges: [], hasad: [], khatm: { kind: "DATE", date: "2028-05-24", remainingUnits: 300, previousDate: null, donePct: 40, holidaysThrough: null },
};
const MONTH = {
  first: "2026-04-18", prev: null, next: null, days: [],
  summary: { present: 1, late: 1, absent: 0, excused: 0, left: 0, unrecorded: 1, mastered: 1, notMastered: 0, tarseekh: 1, murajaah: 1, points: 15 },
};

for (const width of [360, 1280])
  test(`«فتح» يعرض مسيرة الطالب من أعلاها، والرجوع إلى المكان نفسه — ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 600 });
    setupMocks(page);
    const followUp = Array.from({ length: 14 }, (_, i) => ({ ...mockDashboard.followUp[1]!, studentId: `s${i}`, userId: `u${i}`, name: `طالب تجريبي ${i}` }));
    await page.route("**/api/admin/dashboard*", (r) => r.fulfill({ json: { ...mockDashboard, followUp } }));
    const asked: string[] = [];
    await page.route("**/api/students/*/journey*", (r) => { const url = new URL(r.request().url()); asked.push(url.pathname); return r.fulfill({ json: url.searchParams.has("month") ? MONTH : PROFILE }); });
    await page.goto("/admin/analytics");
    const row = page.getByTestId("followup-row-s11");
    await expect(row).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("dialog")).toHaveCount(0); // «أكمل اسمك» لمن لا اسم له وحده
    // الجوال بطاقاتٌ بلا جدول، ولا تمرير أفقيّ
    await expect(page.getByTestId("followup-section").locator("table")).toHaveCount(width < 900 ? 0 : 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    const button = row.getByRole("button", { name: "فتح" });
    await button.scrollIntoViewIfNeeded();
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(0);
    await button.click();

    await expect(page.getByTestId("student-page").getByRole("heading", { name: "طالب تجريبي 11" })).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/analytics\?student=s11$/);
    await expect(page.getByTestId("dashboard-content")).toBeHidden();
    await expect(page.getByTestId("student-page")).toContainText("البقرة"); // موضع حفظه من ملفّه
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect.poll(() => asked).toContain("/api/students/s11/journey");

    await page.getByRole("button", { name: "رجوع" }).click();
    await expect(row).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
  });
