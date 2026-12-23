import { test, expect } from "@playwright/test";

// بيانات وهمية: عشرة طلاب لاختبار الجوال
const MOCK_STUDENTS = Array.from({ length: 10 }, (_, i) => ({
  studentId: `student-${i + 1}`,
  name: `الطالب ${i + 1}`,
  program: "MARAQI",
  attendanceStatus: null,
  todayHifzDone: false,
  tarseekhDone: null,
  stageLabel: "السادس",
  hizb: null,
  weeklyPercent: null,
  weeklyComplete: false,
  deferredToday: false,
  mustRepeat: false,
  started: true,
  yesterday: null,
  required: null,
}));

const MOCK_PANEL = {
  today: {
    status: "ACTIVE",
    newHifz: null,
    tarseekh: [],
    murajaah: null,
    hasTarsikh: false,
    hasMuraja: false,
  },
  qaidah: null,
};

// تزوير جلسة Supabase عبر localStorage قبل تحميل الصفحة
const FAKE_SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  refresh_token: "mock-refresh",
  expires_at: 9999999999,
  token_type: "bearer",
  user: { id: "user-1", email: "test@example.com", role: "authenticated" },
});

test.describe("الشاشة الموحّدة — الجوال: القائمة ثمّ لوحة الطالب بملء الشاشة", () => {
  test.beforeEach(async ({ page }) => {
    // حقن الجلسة الوهمية في localStorage لأي مفتاح Supabase
    await page.addInitScript((session) => {
      const origGetItem = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
        return origGetItem.call(this, key);
      };
    }, FAKE_SESSION);

    // تزوير استجابات API
    await page.route("**/api/me", (route) =>
      route.fulfill({ json: { name: "معلّم تجريبي", roles: ["TEACHER"] } }),
    );
    await page.route("**/api/attendance/circles", (route) =>
      route.fulfill({ json: { circles: [{ id: "c1", nameAr: "الحلقة" }] } }),
    );
    await page.route("**/api/economy/grant", (route) =>
      route.fulfill({ json: { items: [] } }),
    );
    await page.route("**/api/circles/c1/unified**", (route) =>
      route.fulfill({ json: { students: MOCK_STUDENTS, absentDefault: false } }),
    );
    // استجابة تفاصيل البطاقة per-student
    await page.route("**/api/students/**/unified-panel**", (route) =>
      route.fulfill({ json: MOCK_PANEL }),
    );
    // تجاهل أي طلبات Supabase أخرى
    await page.route("**supabase**", (route) => route.fulfill({ json: {} }));
  });

  test("الضغط على الطالب السادس يفتح لوحته ويُخفي القائمة، وزرّ الرجوع في المتصفّح يعيدها", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/unified");

    const rows = page.locator("[data-testid='student-row']");
    await expect(rows).toHaveCount(10, { timeout: 10_000 });
    await rows.nth(5).locator("button").first().click();

    const card = page.locator("[data-testid='student-inline-card']");
    await expect(card).toContainText("الطالب 6", { timeout: 5_000 });
    await expect(rows.first()).toBeHidden();

    await page.goBack();
    await expect(rows.first()).toBeVisible({ timeout: 5_000 });
    await expect(card).toHaveCount(0);
  });
});
