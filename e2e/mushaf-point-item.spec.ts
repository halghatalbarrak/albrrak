import { test, expect, type Page } from "@playwright/test";

// بيانات وهميّة
const FAKE_SESSION = JSON.stringify({
  access_token:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  refresh_token: "mock-refresh",
  expires_at: 9999999999,
  token_type: "bearer",
  user: { id: "user-1", email: "test@example.com", role: "authenticated" },
});

const ITEM_MUSHAF = {
  id: "item-mushaf",
  nameAr: "إحضار المصحف",
  value: 2,
  grantSource: "TEACHER",
  requiresPresent: true,
};

const ITEM_HIFZ = {
  id: "item-hifz",
  nameAr: "حفظ يوم",
  value: 3,
  grantSource: "TEACHER",
  requiresPresent: false,
};

const MOCK_STUDENT_PRESENT = {
  studentId: "s1",
  name: "أحمد الأوّل",
  program: "MARAQI",
  attendanceStatus: "PRESENT",
  todayHifzDone: false,
  tarseekhDone: null,
  stageLabel: "الثالث",
  hizb: 5,
  weeklyPercent: 70,
  weeklyComplete: false,
  deferredToday: false,
  mustRepeat: false,
  started: true,
  yesterday: null,
  required: null,
  noTrack: false,
  points: 50,
};

const MOCK_STUDENT_ABSENT = {
  ...MOCK_STUDENT_PRESENT,
  studentId: "s2",
  name: "بكر الغائب",
  attendanceStatus: "ABSENT_UNEXCUSED",
  points: 0,
};

const MOCK_PANEL = {
  today: {
    status: "ACTIVE",
    newHifz: { kind: "NEW", bound: { fromSurah: 78, fromAyah: 11, toSurah: 78, toAyah: 20 } },
    tarseekh: [],
    murajaah: null,
    hasTarsikh: false,
    hasMuraja: false,
  },
  qaidah: null,
  manualGranted: [],
};

async function setupPage(
  page: Page,
  students = [MOCK_STUDENT_PRESENT, MOCK_STUDENT_ABSENT],
) {
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
      return orig.call(this, key);
    };
  }, FAKE_SESSION);

  await page.route("**/api/me", (r) =>
    r.fulfill({ json: { name: "معلّم الحلقة", roles: ["TEACHER"] } }),
  );
  await page.route("**/api/attendance/circles", (r) =>
    r.fulfill({ json: { circles: [{ id: "c1", nameAr: "الحلقة الأولى" }] } }),
  );
  await page.route("**/api/economy/grant", (r) =>
    r.fulfill({ json: { items: [ITEM_MUSHAF, ITEM_HIFZ] } }),
  );
  await page.route("**/api/circles/c1/unified**", (r) =>
    r.fulfill({ json: { students, absentDefault: false } }),
  );
  await page.route("**/api/students/**/unified-panel**", (r) =>
    r.fulfill({ json: MOCK_PANEL }),
  );
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
}

test.describe("بند نقاط «إحضار المصحف»", () => {

  test("الزرّ يظهر للحاضر ولا يظهر للغائب", async ({ page }) => {
    await setupPage(page);
    await page.route("**/api/students/**/grant-manual", (r) =>
      r.fulfill({ json: { granted: true } }),
    );

    await page.goto("/admin/unified");
    await expect(page.locator("[data-testid='student-row']")).toHaveCount(2, { timeout: 10_000 });

    // افتح بطاقة الحاضر
    await page.locator("[data-student-id='s1']").click();
    await expect(
      page.locator("[data-testid='grant-btn-item-mushaf']"),
    ).toBeVisible({ timeout: 5_000 });

    // افتح بطاقة الغائب
    await page.locator("[data-student-id='s2']").click();
    await expect(
      page.locator("[data-testid='grant-btn-item-mushaf']"),
    ).toHaveCount(0, { timeout: 3_000 });
  });

  test("الزرّ يمنح +٢ ويصير أخضر", async ({ page }) => {
    await setupPage(page, [MOCK_STUDENT_PRESENT]);
    await page.route("**/api/students/s1/grant-manual", (r) =>
      r.fulfill({ json: { granted: true } }),
    );

    await page.goto("/admin/unified");
    await page.locator("[data-testid='student-row']").first().click();

    const btn = page.locator("[data-testid='grant-btn-item-mushaf']");
    await expect(btn).toBeVisible({ timeout: 5_000 });
    await expect(btn).not.toHaveAttribute("data-granted");

    await btn.click();
    await expect(btn).toHaveAttribute("data-granted", "true", { timeout: 5_000 });
    await expect(btn).toContainText("✓");
    await expect(btn).toContainText("إحضار المصحف");
  });

  test("الضغطة الثانية على الزرّ الأخضر تلغي المنح (تراجع)", async ({ page }) => {
    // بدء الحالة بالبند ممنوحاً بالفعل
    const panelWithGrant = { ...MOCK_PANEL, manualGranted: ["item-mushaf"] };
    await setupPage(page, [MOCK_STUDENT_PRESENT]);
    await page.route("**/api/students/s1/unified-panel**", (r) =>
      r.fulfill({ json: panelWithGrant }),
    );
    await page.route("**/api/students/s1/grant-manual", (r) =>
      r.fulfill({ json: { granted: false } }), // تراجع ناجح
    );

    await page.goto("/admin/unified");
    await page.locator("[data-testid='student-row']").first().click();

    const btn = page.locator("[data-testid='grant-btn-item-mushaf']");
    await expect(btn).toHaveAttribute("data-granted", "true", { timeout: 5_000 });

    // ضغطة ثانية = تراجع
    await btn.click();
    await expect(btn).not.toHaveAttribute("data-granted", { timeout: 5_000 });
  });

  test("العدّاد يعرض +٢ في تفصيل نقاط اليوم", async ({ page }) => {
    await setupPage(page, [MOCK_STUDENT_PRESENT]);
    await page.route("**/api/students/s1/grant-manual", (r) =>
      r.fulfill({ json: { granted: true } }),
    );

    await page.goto("/admin/unified");
    await page.locator("[data-testid='student-row']").first().click();

    await page.locator("[data-testid='grant-btn-item-mushaf']").click();
    await expect(page.locator("[data-testid='today-earned-detail']")).toContainText(
      "إحضار المصحف",
      { timeout: 5_000 },
    );
    await expect(page.locator("[data-testid='today-earned-detail']")).toContainText("+٢");
  });
});
