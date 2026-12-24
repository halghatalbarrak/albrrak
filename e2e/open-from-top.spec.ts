/** على الجوال: ما يُفتح من قائمةٍ طويلةٍ يظهر من أعلاه، والرجوع إلى المكان نفسه. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const STUDENTS = Array.from({ length: 40 }, (_, i) => ({ id: `s${i + 1}`, name: `طالب تجريبي ${i + 1}`, circleId: "c1", circleName: "حلقة تجريبية" }));
const PROFILE = { joinedOn: "2026-02-01", circleName: "حلقة تجريبية", teachers: [], program: "MARAQI", trackName: null, position: null, lesson: null, points: 0, notes: [], badges: [], hasad: [], khatm: { kind: "NONE" } };
const MONTH = { first: "2026-04-18", prev: "2026-04-17", next: null, days: [], summary: { present: 0, late: 0, absent: 0, excused: 0, left: 0, unrecorded: 0, mastered: 0, notMastered: 0, tarseekh: 0, murajaah: 0, points: 0 } };

async function setup(page: Page, roles: string[]) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { userId: "u1", name: "مستخدم تجريبي", roles, muddakirStaff: [] } }));
}
const y = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

for (const way of ["زرّ الصفحة", "زرّ الجوال"]) {
  test(`تقرير الطالب يفتح من أعلاه، و${way} يعيد إلى المكان نفسه`, async ({ page }) => {
    await setup(page, ["TEACHER"]);
    await page.route("**/api/student-journey", (r) => r.fulfill({ json: { students: STUDENTS } }));
    await page.route("**/api/students/*/journey**", (r) => r.fulfill({ json: r.request().url().includes("month=") ? MONTH : PROFILE }));
    await page.goto("/admin/report");
    const row = page.getByTestId("journey-student").nth(30);
    await row.scrollIntoViewIfNeeded();
    const before = await y(page);
    expect(before).toBeGreaterThan(300);
    await row.click();

    const heading = page.getByTestId("student-page").getByRole("heading", { name: "طالب تجريبي 31" });
    await expect(heading).toBeInViewport();
    await expect(page.getByTestId("student-month")).toBeVisible();
    expect(await y(page)).toBe(0);
    await expect(row).toBeHidden();

    if (way === "زرّ الجوال") await page.goBack();
    else await page.getByRole("button", { name: "رجوع" }).click();
    await expect(row).toBeInViewport();
    expect(Math.abs((await y(page)) - before)).toBeLessThanOrEqual(2);
    await expect(page).toHaveURL(/\/admin\/report$/);
  });
}

test("الرسائل: فتح رسالةٍ تحت أخرى طويلةٍ مفتوحةٍ لا يُخرجها من الشاشة", async ({ page }) => {
  await setup(page, ["GUARDIAN"]);
  const messages = Array.from({ length: 6 }, (_, i) => ({ id: `m${i}`, studentName: "طالب تجريبي", kind: "WEEKLY", subject: `رسالة تجريبية ${i + 1}`, body: "سطر تجريبي\n".repeat(60), createdAt: "2026-05-10T09:00:00Z", read: true }));
  await page.route("**/api/messages", (r) => r.fulfill({ json: { messages } }));
  await page.goto("/messages");
  await page.getByRole("button", { name: /رسالة تجريبية 1/ }).click();
  const second = page.getByRole("button", { name: /رسالة تجريبية 2/ });
  await second.click();
  await expect(second).toBeInViewport();
});
