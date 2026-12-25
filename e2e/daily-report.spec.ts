/**
 * E2E — تبويب «حلقات اليوم» في صفحة التقارير
 *
 * ١) بطاقةٌ لكلّ حلقة: الحضور والحفظ والترسيخ والمراجعة «س من ص»، أو «لم تُرفع اليوم».
 * ٢) الضغط عليها يفتح طلابها، والرجوع إلى المكان نفسه.
 * ٣) الطالب يرى يومه.
 *
 * جميع الطلبات مُزوَّرة (page.route) — لا اتّصال بقاعدة بيانات.
 */
import { test, expect, type Page } from "@playwright/test";

function makeSession(userId: string) {
  return JSON.stringify({
    access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
    refresh_token: "mock",
    expires_at: 9999999999,
    token_type: "bearer",
    user: { id: userId, email: "test@test.com", role: "authenticated" },
  });
}

const STUDENT_SESSION = makeSession("student-user-1");

const row = (studentId: string, name: string, x: object = {}) => ({ studentId, name, attendanceStatus: null, hifzMastered: null, tarseekhDone: null, murajaahDone: null, murajaahCount: null, ...x });
const REPORT = {
  kind: "circles",
  date: "2026-11-22",
  circles: [
    {
      circleId: "c1", circleName: "حلقة الفجر", total: 3, attended: 2, mastered: 1, tarseekh: 2, murajaah: 1, uploaded: true,
      students: [
        row("s1", "أحمد", { attendanceStatus: "PRESENT", hifzMastered: true, tarseekhDone: true, murajaahDone: true, murajaahCount: 12 }),
        row("s2", "خالد", { attendanceStatus: "LATE", hifzMastered: false, tarseekhDone: true, murajaahDone: false }),
        row("s3", "سعد", { attendanceStatus: "ABSENT_UNEXCUSED" }),
      ],
    },
    ...Array.from({ length: 8 }, (_, i) => ({ circleId: `x${i}`, circleName: `حلقة تجريبية ${i}`, total: 5, attended: 4, mastered: 3, tarseekh: 2, murajaah: 1, uploaded: true, students: [row(`x${i}s`, "طالب")] })),
    { circleId: "c2", circleName: "حلقة العشاء", total: 8, attended: 0, mastered: 0, tarseekh: 0, murajaah: 0, uploaded: false, students: [row("s9", "فهد")] },
  ],
};

const STUDENT_REPORT = {
  kind: "student",
  date: "2026-11-22",
  attendanceStatus: "PRESENT",
  hifzRange: "3:1 → 3:5",
  hifzAttempts: 1,
  tarseekhDone: true,
  murajaahDone: false,
  pointsToday: 25,
};

async function openToday(page: Page, role: string, locale = "ar") {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, makeSession("staff-1"));
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", roles: [role], isMuddakirHafiz: false } }));
  await page.route("**/api/report/daily**", (r) => r.fulfill({ json: REPORT }));
  await page.route("**/api/student-journey", (r) => r.fulfill({ json: { students: [] } }));
  await page.goto("/admin/report/today");
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const role of ["TEACHER", "CIRCLE_MANAGER", "SUPER_ADMIN"]) {
  test(`${role}: بطاقةٌ لكلّ حلقة «س من ص»، ومن لم ترفع يُقال ذلك، بلا أرقامٍ عامّة`, async ({ page }) => {
    await openToday(page, role);
    const card = page.getByTestId("circle-card");
    await expect(card).toHaveCount(10);
    await expect(card.first()).toContainText("الحضور2 من 3الحفظ1 من 3الترسيخ2 من 3المراجعة1 من 3");
    await expect(card.last()).toContainText("لم تُرفع اليوم");
    await expect(card.last()).not.toContainText("من 8");
    await expect(page.getByText("نسبة الحضور")).toHaveCount(0);
    expect(await fits(page)).toBeLessThanOrEqual(0);
  });
}

test("الضغط على الحلقة يفتح طلابها من أعلاها، والرجوع إلى المكان نفسه", async ({ page }) => {
  await openToday(page, "TEACHER");
  await expect(page.getByTestId("circle-card")).toHaveCount(10);
  await page.getByTestId("circle-card").nth(6).scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(0);
  await page.getByTestId("circle-card").nth(6).click();
  await expect(page.getByTestId("circle-page").getByRole("heading")).toHaveText("حلقة تجريبية 5");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.getByRole("button", { name: /رجوع/ }).click();
  await expect(page.getByTestId("circle-page")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);

  await page.getByTestId("circle-card").first().click();
  await expect(page.getByRole("row", { name: /أحمد/ }).getByRole("cell")).toHaveText(["حاضر", "✓", "✓", "12"]);
  await expect(page.getByRole("row", { name: /خالد/ }).getByRole("cell")).toHaveText(["متأخّر", "✗", "✓", "✗"]);
  await expect(page.getByRole("row", { name: /سعد/ }).getByRole("cell")).toHaveText(["غائب", "—", "—", "—"]);
  expect(await fits(page)).toBeLessThanOrEqual(0);
  await page.goBack(); // زرّ الجوال
  await expect(page.getByTestId("circle-card")).toHaveCount(10);
  await page.getByRole("tab", { name: "مسيرة الطالب" }).click();
  await expect(page.getByText("لا طلاب.")).toBeVisible();
});

for (const [locale, text, none] of [["en", "Attendance2 of 3", "Not uploaded today"], ["ru", "Посещение2 из 3", "Сегодня не загружено"]]) {
  test(`بلغة ${locale}`, async ({ page }) => {
    await openToday(page, "TEACHER", locale);
    await expect(page.getByTestId("circle-card").first()).toContainText(text);
    await expect(page.getByTestId("circle-card").last()).toContainText(none);
    await page.getByTestId("circle-card").first().click();
    await expect(page.getByTestId("circle-page")).toBeVisible();
    expect(await fits(page)).toBeLessThanOrEqual(0);
  });
}

test("الطالب يرى يومه", async ({ page }) => {
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, STUDENT_SESSION);

  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) =>
    r.fulfill({ json: { name: "الطالب", roles: ["STUDENT"], isMuddakirHafiz: false } }),
  );
  await page.route("**/api/report/daily**", (r) =>
    r.fulfill({ json: STUDENT_REPORT }),
  );

  await page.route("**/api/student-journey", (r) => r.fulfill({ status: 403, json: { error: "x" } }));
  await page.route("**/api/me/record**", (r) => r.fulfill({ json: { first: "2026-04-18", prev: "2026-04-17", next: null, days: [], summary: { present: 0, late: 0, absent: 0, excused: 0, left: 0, unrecorded: 0, mastered: 0, notMastered: 0, tarseekh: 0, murajaah: 0, points: 0 } } }));
  await page.goto("/admin/report");
  await page.waitForLoadState("networkidle");

  await expect(page.getByText("نقاطي اليوم: 25").first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("student-month")).toContainText("ذو القعدة 1447"); // سجلّه نفسه الذي في صفحته
  await expect(page).toHaveURL(/report\/today$/); // ليست له المسيرة
});
