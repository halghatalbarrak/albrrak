/** الجمعة والسبت والإجازات ليست أيّام حلقات: شاشات المعلّم تقول ذلك ولا تعرض أسماءً تُسجَّل. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const WEEKEND = { holiday: null, next: "2026-05-17" };

async function open(page: Page, path: string, noClass: { holiday: string | null; next: string }, locale = "ar") {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.clock.setFixedTime(new Date("2026-05-15T08:00:00Z")); // جمعة
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { userId: "u1", name: "معلّم تجريبي", roles: ["TEACHER"], muddakirStaff: [] } }));
  await page.route("**/api/attendance/review", (r) => r.fulfill({ json: { pending: 0, canUnlock: false, circles: [] } }));
  await page.route("**/api/attendance/circles", (r) => r.fulfill({ json: { circles: [{ id: "c1", nameAr: "حلقة تجريبية" }] } }));
  await page.route("**/api/economy/grant", (r) => r.fulfill({ json: { items: [] } }));
  await page.route("**/api/circles/c1/attendance**", (r) => r.fulfill({ json: { roster: [], noClass } }));
  await page.route("**/api/circles/c1/unified**", (r) => r.fulfill({ json: { students: [{ studentId: "s1", name: "طالب تجريبي", program: "MARAQI", attendanceStatus: null, setupStatus: { isComplete: true, blockers: [], warnings: [] }, points: 0, todayPoints: 0 }], noClass } }));
  const asked: string[] = [];
  await page.route("**/api/report/daily**", (r) => { asked.push(new URL(r.request().url()).search); return r.fulfill({ json: { kind: "none", date: "2026-05-15", noClass } }); });
  await page.goto(path);
  return asked;
}

for (const path of ["/admin/attendance", "/admin/unified", "/admin/report/today"]) {
  test(`${path}: لا حلقات يوم الجمعة`, async ({ page }) => {
    await open(page, path, WEEKEND);
    await expect(page.getByTestId("no-class")).toContainText("لا حلقات يومي الجمعة والسبت");
    await expect(page.getByTestId("no-class")).toContainText("الأحد");
    await expect(page.getByText("طالب تجريبي")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}

test("الإجازة باسمها، وبالإنجليزيّة والروسيّة", async ({ page }) => {
  await open(page, "/admin/unified", { holiday: "إجازة تجريبية", next: "2026-05-17" });
  await expect(page.getByTestId("no-class")).toContainText("إجازة تجريبية");
  for (const [locale, text] of [["en", "Next class day"], ["ru", "Следующее занятие"]]) {
    await open(page, "/admin/unified", WEEKEND, locale);
    await expect(page.getByTestId("no-class")).toContainText(text);
  }
});

test("«السابق» من الجمعة يذهب إلى الخميس", async ({ page }) => {
  const asked = await open(page, "/admin/report/today", WEEKEND);
  await page.getByRole("button", { name: /السابق/ }).click();
  await expect.poll(() => asked.at(-1)).toBe("?date=2026-05-14");
});
