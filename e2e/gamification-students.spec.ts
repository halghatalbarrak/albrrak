/** «التلعيب»: قائمة الطلاب، وشاشة الرحلة للعرض، والإعدادات خلف زرّها. بيانات وهميّة. */
import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block", viewport: { width: 360, height: 780 } });
const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const ROWS = [
  { id: "s1", name: "طالب تجريبي أول", circleId: "c1", circleName: "حلقة أولى", program: "MARAQI", stage: { kind: "NAME", name: "المرحلة الثانية" } },
  { id: "s2", name: "طالب تجريبي ثانٍ", circleId: "c2", circleName: "حلقة ثانية", program: "QAIDAH_MADANIYYAH", stage: null },
  { id: "s3", name: "حافظ تجريبي", circleId: null, circleName: null, program: "MUDDAKIR", stage: { kind: "DEGREE", n: 4 } },
];
const JOURNEY = {
  streak: { current: 5, longest: 12 }, points: { balance: 340, week: 25, last: null }, motivations: [], justAwarded: [],
  roadmaps: [],
  badges: { earned: [{ code: "STREAK_7", nameAr: "أسبوع كامل", descAr: "سبعة أيام", emoji: "🔥", category: "REGULARITY", earnedAt: "2026-05-10" }], upcoming: [{ code: "STREAK_30", nameAr: "شهر كامل", descAr: "ثلاثون يوماً", emoji: null, category: "REGULARITY" }] },
};
const MAPS = { maps: [{ program: "MARAQI", stage: "المرحلة الثانية", stageNo: null, stations: [{ state: "DONE", stars: 3, name: "الأولى" }, { state: "CURRENT", stars: 0, name: "الثانية", progress: { done: 3, total: 8 } }, { state: "LOCKED", stars: 0, name: "الثالثة" }] }] };
const SETTINGS = {
  badges: [{ id: "b1", code: "STREAK_7", kind: "STREAK_DAYS", threshold: 7, category: "REGULARITY", nameAr: "أسبوع كامل", descAr: "سبعة أيام", emoji: "🔥", active: true }],
  templates: [{ kind: "BADGE_NEAR", textAr: "بقي {remaining} لوسام «{badge}»", active: true }],
};

async function open(page: Page, roles: string[], staff: string[] = [], locale = "ar") {
  const posts: unknown[] = [];
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", roles, muddakirStaff: staff } }));
  await page.route("**/api/khatm?*", (r) => r.fulfill({ json: { s1: { kind: "NO_TRACK", donePct: 0 } } }));
  await page.route("**/api/gamification/students*", (r) => r.fulfill({ json: { students: ROWS } }));
  await page.route("**/api/gamification/students/s1", (r) => r.fulfill({ json: JOURNEY }));
  await page.route("**/api/journey-map?student=s1", (r) => r.fulfill({ json: MAPS }));
  await page.route("**/api/admin/gamification", (r) => {
    if (r.request().method() === "POST") posts.push(r.request().postDataJSON());
    return r.fulfill({ json: SETTINGS });
  });
  await page.goto("/admin/gamification");
  return posts;
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test("القائمة: المرحلة بجانب الاسم، والبحث والتصفية بالحلقة، والرجوع إليها", async ({ page }) => {
  await open(page, ["CIRCLE_MANAGER"]);
  const rows = page.getByTestId("gami-student");
  await expect(rows).toHaveCount(3, { timeout: 10_000 });
  await expect(rows.nth(0)).toContainText("المرحلة الثانية");
  await expect(rows.nth(1)).toContainText("بلا مرحلة");
  await expect(rows.nth(2)).toContainText("التثبيت · الدرجة 4");
  await expect(page.getByText("أسبوع كامل")).toHaveCount(0);
  await fits(page);
  await page.getByLabel("الحلقة", { exact: true }).selectOption("c2");
  await expect(rows).toHaveCount(1);
  await page.getByLabel("الحلقة", { exact: true }).selectOption("");
  await page.getByLabel("ابحث باسم الطالب").fill("أول");
  await expect(rows).toHaveCount(1);
  await rows.first().click();
  const journey = page.getByTestId("gami-journey");
  await expect(journey.getByTestId("journey-map")).toContainText("المرحلة الثانية");
  await journey.getByTestId("journey-station").nth(1).dispatchEvent("click");
  await expect(page.getByTestId("journey-info")).toContainText("3 من 8");
  await page.keyboard.press("Escape");
  await expect(journey).toContainText("أسبوع كامل");
  await expect(journey.locator("input, textarea, select")).toHaveCount(0);
  await fits(page);
  await page.getByRole("button", { name: "رجوع" }).click();
  await expect(rows).toHaveCount(1);
});

test("الإعدادات خلف زرّها: بلا رموزٍ إنجليزيّة، والمحفوظ بمتغيّراته الأصليّة", async ({ page }) => {
  const posts = await open(page, ["CIRCLE_MANAGER"]);
  await page.getByTestId("gami-settings").click({ timeout: 10_000 });
  const panel = page.getByTestId("gami-settings-panel");
  await expect(panel).toContainText("أسبوع كامل");
  expect(await panel.innerText()).not.toMatch(/[A-Za-z]/);
  const text = panel.getByLabel("النصّ");
  await expect(text).toHaveValue("بقي {الباقي} لوسام «{الوسام}»");
  await text.fill("تبقّى {الباقي} على «{الوسام}»");
  await panel.getByRole("button", { name: "حفظ" }).last().click();
  await expect.poll(() => posts).toEqual([{ action: "template", kind: "BADGE_NEAR", patch: { textAr: "تبقّى {remaining} على «{badge}»" } }]);
  await fits(page);
});

test("مشرف المُدَّكِر ومدير برنامجه يرون القائمة بلا زرّ الإعدادات", async ({ page }) => {
  await open(page, ["ARIF"]);
  await expect(page.getByTestId("gami-student")).toHaveCount(3, { timeout: 10_000 });
  await expect(page.getByTestId("gami-settings")).toHaveCount(0);
  await page.goto("/admin/gamification?settings=1");
  await expect(page.getByTestId("gami-student")).toHaveCount(3, { timeout: 10_000 });
  await expect(page.getByTestId("gami-settings-panel")).toHaveCount(0);
});

for (const [locale, stage] of [["en", "Stabilization · Degree 4"], ["ru", "Укрепление · ступень 4"]]) {
  test(`القائمة بلغة ${locale}`, async ({ page }) => {
    await open(page, ["SUPER_ADMIN"], [], locale);
    await expect(page.getByTestId("gami-student").nth(2)).toContainText(stage!, { timeout: 10_000 });
    await fits(page);
  });
}
