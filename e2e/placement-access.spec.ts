/** تسكين الطلاب لمعلّم الحلقة ومدير مُدَّكِر على الجوال، وشارات البالغين في قائمة الطلاب. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const kid = { studentId: "s1", name: "طالب تجريبي", age: 9, gender: "MALE", program: "MARAQI" };
const hafiz = { studentId: "s2", name: "حافظ تجريبي", age: 24, gender: "MALE", program: "MUDDAKIR" };
const circle = (id: string, name: string, own: boolean) => ({ id, name, gender: "MALE", own });
const recent = [{ studentId: "s8", name: "طالب سابق", circleName: "حلقة تجريبية", by: "معلّم تجريبي", at: "2026-05-13T14:00:00Z" }];

async function open(page: Page, me: { roles: string[]; muddakirStaff: string[] }, board: object, locale = "ar") {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.clock.setFixedTime(new Date("2026-05-14T08:00:00Z"));
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { userId: "u1", name: "مستخدم تجريبي", ...me } }));
  const sent: unknown[] = [];
  await page.route("**/api/placement", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: sent.length ? { ...board, waiting: [] } : board });
    sent.push(r.request().postDataJSON());
    return r.fulfill({ status: 201, json: { circleName: "حلقة تجريبية" } });
  });
  await page.goto("/admin/placement");
  return sent;
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const TEACHER = { roles: ["TEACHER"], muddakirStaff: [] };

test("المعلّم: يسكّن في حلقته بضغطة، ويرى من سكّن ومتى", async ({ page }) => {
  const sent = await open(page, TEACHER, { waiting: [kid], circles: [circle("c1", "حلقة تجريبية", true)], position: [{ ...kid, studentId: "s3", name: "طالب آخر", circleName: "حلقة تجريبية" }], recent });
  await expect(page.getByTestId("place-row")).toContainText("9 سنة · مراقي");
  await expect(page.getByTestId("place-row").getByRole("combobox")).toHaveCount(0); // حلقةٌ واحدة: لا اختيار
  await expect(page.getByTestId("position-row").getByRole("link", { name: "حدّد موضعه" })).toHaveAttribute("href", "/admin/students/s3/placement");
  await expect(page.getByTestId("place-log")).toContainText("سكّنه معلّم تجريبي");
  expect(await fits(page)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "سكّن في حلقة تجريبية" }).click();
  await expect(page.getByRole("status")).toContainText("سُكّن طالب تجريبي في حلقة تجريبية");
  await expect(page.getByTestId("place-row")).toHaveCount(0);
  expect(sent).toEqual([{ studentId: "s1", circleId: "c1" }]);
});

test("مدير مُدَّكِر: يختار أيّ حلقة لطالب مُدَّكِر", async ({ page }) => {
  const sent = await open(page, { roles: [], muddakirStaff: ["MANAGER"] }, { waiting: [hafiz], circles: [circle("c1", "حلقة أولى", false), circle("c2", "حلقة ثانية", false)], position: [], recent: [] });
  await expect(page.getByRole("button", { name: "سكّن", exact: true })).toBeDisabled();
  await page.getByLabel("الحلقة").selectOption("c2");
  await page.getByRole("button", { name: "سكّن", exact: true }).click();
  await expect(page.getByRole("status")).toBeVisible();
  expect(sent).toEqual([{ studentId: "s2", circleId: "c2" }]);
});

for (const [locale, title, button] of [["en", "Waiting for a circle (1)", "Place in"], ["ru", "Ожидают кружка (1)", "Распределить"]]) {
  test(`بلغة ${locale}`, async ({ page }) => {
    await open(page, TEACHER, { waiting: [kid], circles: [circle("c1", "حلقة تجريبية", true)], position: [], recent }, locale);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByRole("button", { name: button })).toBeVisible();
    expect(await fits(page)).toBeLessThanOrEqual(0);
  });
}

test("المعلّم في صفحة الموضع: لا تغيير برنامجٍ ولا تاريخ، ويعود إلى التسكين بعد الحفظ", async ({ page }) => {
  await open(page, TEACHER, { waiting: [], circles: [], position: [], recent: [] });
  await page.route("**/api/students/s3/placement", (r) => r.fulfill({ json: r.request().method() === "GET" ? { full: false, studentName: "طالب آخر", programKey: "QAIDAH_MADANIYYAH", pending: null, programs: [], history: [], maraqi: null, qaidah: { currentLessonId: null, lessons: [{ id: "l1", nameAr: "درس أوّل", chapterName: null }] } } : { placedBefore: 0 } }));
  await page.goto("/admin/students/s3/placement");
  await expect(page.getByText("درس أوّل")).toBeAttached();
  await expect(page.getByRole("button", { name: "تغيير البرنامج" })).toHaveCount(0);
  await page.getByRole("button", { name: "حفظ التسكين" }).click();
  await expect(page).toHaveURL(/admin\/placement$/);
});
