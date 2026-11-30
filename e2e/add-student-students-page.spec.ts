/**
 * E2E — زرّ «+ إضافة طالب» في admin/students
 * يتحقّق من: ظهور الزرّ، فتح النموذج بقائمة اختيار حلقة، إضافة ناجحة.
 */
import { test, expect, type Page } from "@playwright/test";

const FAKE_SESSION = JSON.stringify({
  access_token:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLXJlZ2lzdHJhciIsImV4cCI6OTk5OTk5OTk5OX0.mock",
  refresh_token: "mock",
  expires_at: 9999999999,
  token_type: "bearer",
  user: { id: "user-registrar", email: "r@r.com", role: "authenticated" },
});

const CIRCLES = [
  { id: "circle-1", nameAr: "حلقة الفجر", programKey: "MARAQI" },
  { id: "circle-2", nameAr: "حلقة المغرب", programKey: "QAIDAH_MADANIYYAH" },
];

const PROGRAMS = [
  { id: "prog-1", key: "MARAQI", nameAr: "مراقي" },
  { id: "prog-2", key: "QAIDAH_MADANIYYAH", nameAr: "القاعدة المدنيّة" },
];

const EXISTING_STUDENTS = [
  {
    id: "std-1", name: "فهد الأوّل", age: 12, state: "IN_MARAQI",
    gender: "MALE", circle: "حلقة الفجر", guardian: "أبو فهد",
    pendingPlacementId: null, enrollmentId: "enr-1", suspendedAt: null,
  },
];

async function setupMocks(page: Page, addResult = { studentId: "std-new", duplicate: false }) {
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
      return orig.call(this, key);
    };
  }, FAKE_SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));

  await page.route("**/api/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ id: "user-registrar", name: "مسجّل", roles: ["REGISTRAR"], email: "r@r.com" }),
    });
  });

  await page.route("**/api/admin/students", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ students: EXISTING_STUDENTS }),
    });
  });

  await page.route("**/api/admin/circles", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ circles: CIRCLES }),
    });
  });

  await page.route("**/api/programs", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ programs: PROGRAMS }),
    });
  });

  await page.route("**/api/circles/circle-1/add-student", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ lessons: [] }),
      });
    } else {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify(addResult),
      });
    }
  });

  await page.route("**/api/circles/circle-2/add-student", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          lessons: [
            { id: "les-1", nameAr: "الدرس الأوّل", chapterName: "الباب الأوّل" },
          ],
        }),
      });
    } else {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify(addResult),
      });
    }
  });
}

test.describe("زرّ إضافة طالب في صفحة الطلاب", () => {
  test("الزرّ يظهر ويفتح النموذج مع قائمة اختيار الحلقة", async ({ page }) => {
    await setupMocks(page);
    await page.goto("/admin/students");

    // الزرّ موجود
    const btn = page.getByTestId("open-add-student");
    await expect(btn).toBeVisible({ timeout: 8000 });

    // النقر يفتح المودال مع قائمة اختيار الحلقة
    await btn.click();
    const circleSelect = page.getByTestId("add-student-circle");
    await expect(circleSelect).toBeVisible({ timeout: 4000 });

    // خيارات الحلقة موجودة
    await expect(circleSelect.locator("option[value='circle-1']")).toHaveCount(1);
    await expect(circleSelect.locator("option[value='circle-2']")).toHaveCount(1);
  });

  test("اختيار حلقة يُظهر حقول مراقي ويُتيح الإرسال", async ({ page }) => {
    await setupMocks(page);
    await page.goto("/admin/students");

    await page.getByTestId("open-add-student").click();

    // اختر الحلقة الأولى (مراقي)
    await page.getByTestId("add-student-circle").selectOption("circle-1");

    // اختر برنامج مراقي
    const programSelect = page.getByTestId("add-student-program");
    await expect(programSelect).toBeVisible({ timeout: 4000 });
    await programSelect.selectOption({ label: "مراقي" });

    // حقول مراقي تظهر
    await expect(page.getByTestId("add-student-maraqi-fields")).toBeVisible({ timeout: 3000 });

    // أكمل الحقول الأساسيّة
    await page.getByTestId("add-student-name").fill("طالب اختبار");
    await page.getByTestId("add-student-dob-day").selectOption("1");
    await page.getByTestId("add-student-dob-month").selectOption("1");
    await page.getByTestId("add-student-dob-year").selectOption("2015");
    await page.getByTestId("add-student-guardian-phone").fill("0501234567");

    // الإرسال ينجح
    const submitBtn = page.getByTestId("add-student-submit");
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();

    // المودال يُغلق بعد النجاح (النموذج يختفي)
    await expect(page.getByTestId("add-student-form")).not.toBeVisible({ timeout: 5000 });
  });

  test("اختيار حلقة قاعدة مدنيّة يُحمِّل الدروس", async ({ page }) => {
    await setupMocks(page);
    await page.goto("/admin/students");

    await page.getByTestId("open-add-student").click();
    await page.getByTestId("add-student-circle").selectOption("circle-2");

    // اختر القاعدة المدنيّة
    const programSelect = page.getByTestId("add-student-program");
    await expect(programSelect).toBeVisible({ timeout: 4000 });
    await programSelect.selectOption({ label: "القاعدة المدنيّة" });

    // حقول القاعدة تظهر مع درس واحد على الأقلّ
    await expect(page.getByTestId("add-student-qaidah-fields")).toBeVisible({ timeout: 3000 });
    await expect(page.getByTestId("add-student-qaidah-lesson")).toBeVisible({ timeout: 4000 });
  });
});
