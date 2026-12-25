/** «التلعيب»: قائمة الطلاب، وشاشة الرحلة للعرض، والإعدادات خلف زرّها. بيانات وهميّة. */
import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block", viewport: { width: 360, height: 780 }, contextOptions: { reducedMotion: "reduce" } });
const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const ROWS = [
  { id: "s1", name: "طالب تجريبي أول", circleId: "c1", circleName: "حلقة أولى", program: "MARAQI", stage: { kind: "NAME", name: "المرحلة الثانية" } },
  { id: "s2", name: "طالب تجريبي ثانٍ", circleId: "c2", circleName: "حلقة ثانية", program: "QAIDAH_MADANIYYAH", stage: null },
  { id: "s3", name: "حافظ تجريبي", circleId: null, circleName: null, program: "MUDDAKIR", stage: { kind: "DEGREE", n: 4 } },
];
const station = (n: number, state: string, more = {}) => ({ n, state, stars: null, range: null, pages: null, label: null, progress: null, ...more });
const part = (surah: number) => ({ fromSurah: surah, fromAyah: 1, toSurah: surah, toAyah: 3 });
const STATIONS = Array.from({ length: 12 }, (_, i) => i < 5 ? station(i + 1, "DONE", { stars: i === 1 ? 2 : 3, range: part(114 - i) }) : i === 5 ? station(6, "CURRENT", { range: part(109), progress: { done: 3, total: 8 } }) : station(i + 1, "LOCKED", { range: part(114 - i) }));
const JOURNEY = {
  name: "طالب تجريبي أول", started: true, finished: ["QAIDAH_MADANIYYAH"], maps: [{ programKey: "MARAQI", stage: "المرحلة الثانية", stations: STATIONS }],
  next: { code: "STREAK_30", kind: "STREAK_DAYS", nameAr: "شهر كامل", descAr: "ثلاثون يوماً", emoji: null, category: "REGULARITY", progress: { done: 5, total: 30 } },
  today: { tasks: [{ kind: "HIFZ", done: true, range: part(109), pages: null, units: null, label: null }, { kind: "MURAJAAH", done: false, range: null, pages: null, units: 4, label: null }], points: [{ nameAr: "بند تجريبي", value: 10 }] },
  streak: { current: 5, longest: 12 }, points: { balance: 340, week: 25, last: null }, motivations: [{ type: "BADGE_NEAR", text: "رسالة تحفيز" }], justAwarded: [], roadmaps: [],
  badges: { earned: [{ code: "STREAK_7", kind: "STREAK_DAYS", nameAr: "أسبوع كامل", descAr: "سبعة أيام", emoji: "🔥", category: "REGULARITY", earnedAt: "2026-05-10" }], upcoming: [{ code: "STREAK_30", kind: "STREAK_DAYS", progress: null, nameAr: "شهر كامل", descAr: "ثلاثون يوماً", emoji: null, category: "REGULARITY" }] },
};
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
  await page.route("**/api/admin/gamification", (r) => {
    if (r.request().method() === "POST") posts.push(r.request().postDataJSON());
    return r.fulfill({ json: SETTINGS });
  });
  await page.goto("/admin/gamification");
  return posts;
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

/** الشاشة نفسها لكلّ من يفتحها. */
async function journeyScreen(page: Page) {
  const map = page.getByTestId("journey-map"), dialog = page.getByRole("dialog");
  await expect(map.locator("[data-state=DONE]")).toHaveCount(5, { timeout: 10_000 });
  await expect(map.locator("[data-state=CURRENT]")).toHaveText("6");
  await expect(map.locator("[data-state=LOCKED]")).toHaveCount(6);
  await expect(map.getByTestId("chest")).toHaveCount(3); // ٥ و١٠ وختم المرحلة
  await expect(map.locator("[data-testid=chest][data-open=true]")).toHaveCount(1);
  // لا محطّة تغطّي صندوقاً: وسط كلّ صندوقٍ يُضغط هو نفسه.
  for (const chest of await map.getByTestId("chest").all()) await chest.click({ trial: true });
  await expect(page.getByText("مراقي — المرحلة الثانية")).toBeVisible();
  await expect(page.getByText("القاعدة المدنية ✓")).toBeVisible();
  // الترتيب: متى يختم، ثمّ النقاط، ثمّ الخريطة، ثمّ الوسام القادم والمهمّة والأوسمة والتشجيع.
  const tops = await Promise.all(["khatm-card", "hud-points", "journey-map", "journey-next", "journey-today", "journey-badges", "journey-cheer"].map(async (id) => (await page.getByTestId(id).boundingBox())!.y));
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  await expect(page.getByTestId("task-HIFZ")).toContainText("حفظت");
  await expect(page.getByTestId("task-MURAJAAH")).toContainText("4 وحدات");
  await expect(page.getByTestId("journey-today")).toContainText("+10");
  await expect(page.getByTestId("journey-cheer")).toContainText("أحسنت يا طالب");
  await expect(page.getByTestId("journey-cheer")).toContainText("بقي لك 5 محطات");
  await map.getByTestId("station").nth(5).click();
  await expect(dialog).toContainText("الكافرون");
  await expect(dialog).toContainText("3 من 8");
  await page.keyboard.press("Escape");
  await map.getByTestId("station").nth(6).click();
  await expect(dialog).toContainText("تُفتح بعد إتمام المحطة 6");
  await page.keyboard.press("Escape");
  await fits(page);
}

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
  await journeyScreen(page);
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

test("الطالب ووليّ الأمر والمعلّم يرون الشاشة نفسها، ووليّ الأمر يبدّل بين أبنائه", async ({ page }) => {
  await open(page, ["TEACHER"]);
  await page.route("**/api/khatm?*", (r) => r.fulfill({ json: Object.fromEntries(["s1", "s2", "me"].map((id) => [id, { kind: "NO_TRACK", donePct: 7 }])) }));
  await page.route("**/api/me/journey", (r) => r.fulfill({ json: JOURNEY }));
  await page.route("**/api/me/guarded", (r) => r.fulfill({ json: { students: [{ studentId: "s1", name: "ابن تجريبي أول" }, { studentId: "s2", name: "ابن تجريبي ثانٍ" }, { studentId: "s3", name: "ابن حافظ تجريبي", hafiz: true }] } }));
  await page.route("**/api/gamification/students/s2", (r) => r.fulfill({ json: { ...JOURNEY, name: "سالم تجريبي", started: false, streak: { current: 0, longest: 0 }, points: { balance: 0, week: 0, last: null }, badges: { earned: [], upcoming: [] }, maps: [{ programKey: "MARAQI", stage: null, stations: STATIONS.map((x) => ({ ...x, stars: null, state: x.n === 1 ? "CURRENT" : "LOCKED" })) }] } }));
  await page.getByTestId("gami-student").first().click({ timeout: 10_000 });
  await journeyScreen(page);
  await expect(page.getByRole("link", { name: "التقارير", exact: true }).last()).toHaveAttribute("href", "/admin/report?student=s1");
  await page.goto("/me/journey");
  await journeyScreen(page);
  await page.goto("/guardian/journey");
  await journeyScreen(page);
  // الحافظ: لا رحلة له هنا.
  await expect(page.getByRole("button", { name: "ابن حافظ تجريبي" })).toHaveCount(0);
  await expect(page.getByText("رحلة الابن في برنامج المُدَّكِر تظهر له ولمشرفه.")).toBeVisible();
  // من لم يبدأ: الخريطة وأوّل محطّةٍ مضيئة وترحيب، بلا أصفار.
  await page.getByRole("button", { name: "ابن تجريبي ثانٍ" }).click();
  await expect(page.getByTestId("journey-cheer")).toContainText("أهلاً بك يا سالم");
  await expect(page.getByTestId("journey-map").locator("[data-state=CURRENT]")).toHaveText("1");
  await expect(page.locator("[data-testid^=hud-]")).toHaveCount(0);
  await fits(page);
});

for (const [locale, stage] of [["en", "Stabilization · Degree 4"], ["ru", "Укрепление · ступень 4"]]) {
  test(`القائمة بلغة ${locale}`, async ({ page }) => {
    await open(page, ["SUPER_ADMIN"], [], locale);
    await expect(page.getByTestId("gami-student").nth(2)).toContainText(stage!, { timeout: 10_000 });
    await fits(page);
  });
}
