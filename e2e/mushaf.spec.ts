/** المصحف في التسميع: الفتح على المقطع، والتقليب، والتظليل والعدّ، والأخطاء السابقة، والرجوع. الخطّ بديلٌ والبيانات وهميّة. */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const FONT = readFileSync("node_modules/next/dist/compiled/@vercel/og/noto-sans-v27-latin-regular.ttf");
const SPOT = { surah: 112, ayah: 2, word: 1, page: 604, kind: "ERROR", times: 2, last: "2026-01-19", reviewed: null };

async function setup(page: Page, me: object, spots: object = { spots: [SPOT], today: [] }, locale = "ar") {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/mushaf/v4/*.woff2*", (r) => r.fulfill({ body: FONT, contentType: "font/woff2", headers: { "access-control-allow-origin": "*" } }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", roles: [], muddakirStaff: [], ...me } }));
  const sent: { action: string; kind?: string | null; word: number; sessionId?: string | null }[] = [];
  await page.route("**/api/mushaf/marks**", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: spots });
    const b = r.request().postDataJSON() as (typeof sent)[number];
    sent.push(b);
    const errors = new Set<string>();
    for (const x of sent) { const k = JSON.stringify([x.word, x.sessionId]); if (x.kind === "ERROR") errors.add(k); else errors.delete(k); }
    return r.fulfill({ json: b.action === "review" ? { reviewed: "2026-01-20" } : { count: errors.size, reverted: false } });
  });
  return sent;
}
const word = (page: Page, s: number, a: number, w: number) => page.locator(`[data-s="${s}"][data-a="${a}"][data-w="${w}"]`);
const shade = async (page: Page, s: number, a: number, w: number) => (await word(page, s, a, w).getAttribute("class"))!.match(/_(pastError|pastHesitation|error|hesitation)_/)?.[1] ?? null;

const PANEL = {
  today: {
    status: "ACTIVE", newHifz: { kind: "NEW", bound: { fromSurah: 112, fromAyah: 1, toSurah: 112, toAyah: 4 } },
    tarseekh: [{ fromSurah: 113, fromAyah: 1, toSurah: 113, toAyah: 5, savedErrors: 0, sessionId: "u1" }], murajaah: null, hasTarsikh: true, hasMuraja: false,
  },
  qaidah: null, manualGranted: [],
};
async function teacher(page: Page, spots?: object) {
  const sent = await setup(page, { userId: "user-1", roles: ["TEACHER"] }, spots);
  await page.route("**/api/attendance/circles", (r) => r.fulfill({ json: { circles: [{ id: "c1", nameAr: "حلقة تجريبية" }] } }));
  await page.route("**/api/economy/grant", (r) => r.fulfill({ json: { items: [] } }));
  await page.route("**/api/circles/c1/unified**", (r) => r.fulfill({ json: { students: [{ studentId: "s1", name: "طالب تجريبي", program: "MARAQI", attendanceStatus: "PRESENT", todayHifzDone: false, tarseekhDone: null, stageLabel: "الأولى", hizb: 60, weeklyPercent: 0, weeklyComplete: false, deferredToday: false, mustRepeat: false, started: true, yesterday: null, required: null }], absentDefault: false } }));
  await page.route("**/api/students/s1/unified-panel**", (r) => r.fulfill({ json: PANEL }));
  await page.goto("/admin/unified");
  await page.getByText("طالب تجريبي").first().click();
  return sent;
}

test("المعلّم: يفتح على المقطع، والسابق باهت، والخطأ والتردّد يُظلَّلان والعدّ يدخل وحده", async ({ page }) => {
  const sent = await teacher(page);
  await page.getByTestId("open-mushaf").nth(1).click();
  const mushaf = page.getByTestId("mushaf");
  await expect(mushaf.getByTestId("mushaf-page-604")).toBeVisible();
  await expect(mushaf.getByTestId("mushaf-where")).toContainText("صفحة 604 · الجزء 30");
  // لا يُحمَّل إلّا الصفحة وما حولها.
  expect(await mushaf.locator('[data-testid^="mushaf-page-"]').count()).toBeLessThanOrEqual(2);
  await expect.poll(() => shade(page, 112, 2, 1)).toBe("pastError");
  await word(page, 113, 2, 1).click();
  await word(page, 113, 3, 0).click(); // رقم الآية ⟵ الآية كلّها
  await expect.poll(() => shade(page, 113, 3, 2)).toBe("error");
  await mushaf.getByTestId("mark-HESITATION").click();
  await word(page, 113, 4, 1).click();
  expect([await shade(page, 113, 2, 1), await shade(page, 113, 4, 1)]).toEqual(["error", "hesitation"]);
  await expect(mushaf.getByTestId("mark-ERROR")).toContainText("2");
  await mushaf.getByTestId("mark-ERROR").click();
  await word(page, 113, 2, 1).click(); // ثانيةً ⟵ تزول
  await expect.poll(() => shade(page, 113, 2, 1)).toBeNull();
  await word(page, 112, 1, 1).click(); // خارج الوحدة
  await expect(mushaf.getByRole("status")).toHaveText("الموضع خارج المقطع المطلوب.");
  await expect.poll(() => sent.map((x) => [x.word, x.kind, x.sessionId])).toEqual([[1, "ERROR", "u1"], [0, "ERROR", "u1"], [1, "HESITATION", "u1"], [1, null, "u1"]]);
  // رجوع الجوّال يغلق المصحف وحده، والشاشة تحته كما كانت.
  await page.goBack();
  await expect(mushaf).toHaveCount(0);
  await expect(page.getByTestId("consol-btn-errors")).toContainText("1");
  await expect(page).toHaveURL(/\/admin\/unified/);
});

test("الإغلاق لا يضيع ما أُدخل، وفشل الحفظ يعيد العلامة ويخبر", async ({ page }) => {
  await teacher(page);
  await page.getByRole("button", { name: "3", exact: true }).click(); // المحاولات
  await page.getByTestId("open-mushaf").first().click();
  await expect(word(page, 112, 1, 1)).toBeVisible();
  await page.route("**/api/mushaf/marks", (r) => r.fulfill({ status: 500, json: {} }));
  await word(page, 112, 1, 1).click();
  await expect(page.getByTestId("mushaf").getByRole("status")).toHaveText("لم تُحفظ العلامة. تحقّق من الاتصال ثم أعد الضغط.");
  await expect.poll(() => shade(page, 112, 1, 1)).toBeNull();
  await page.getByTestId("mushaf").getByRole("button", { name: "إغلاق" }).click();
  await expect(page.getByTestId("mushaf")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "3", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/\/admin\/unified/);
});

test("مواضع أخطائي: بتاريخها، والفتح مظلَّل، والتقليب والسورة والجزء، و«راجعت هذا الموضع»", async ({ page }) => {
  const sent = await setup(page, { roles: ["STUDENT"] });
  await page.goto("/me/weakness");
  const spot = page.getByTestId("mistake-spot");
  await expect(spot).toContainText("الإخلاص · الآية 2 · الكلمة 1");
  await expect(spot).toContainText("تكرر 2 مرات");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await spot.getByRole("button", { name: "افتح الموضع" }).click();
  await expect.poll(() => shade(page, 112, 2, 1)).toBe("error");
  await expect(page.getByTestId("mark-ERROR")).toHaveCount(0); // القراءة بلا تسجيل
  const where = page.getByTestId("mushaf-where");
  await page.getByRole("button", { name: "الوجه السابق" }).click();
  await expect(where).toContainText("صفحة 603");
  // السحب: المصحف من اليمين، فالصفحة 602 عن يمين 603.
  await page.getByTestId("mushaf-page-603").waitFor();
  const strip = page.locator("[data-keep-digits]");
  await expect.poll(() => strip.evaluate((el) => -el.scrollLeft / el.clientWidth)).toBe(602);
  await strip.evaluate((el) => { el.scrollBy({ left: el.clientWidth, behavior: "instant" }); });
  await expect(where).toContainText("صفحة 602");
  await where.click();
  await page.getByLabel("السورة").selectOption("36");
  await expect(where).toContainText("سورة يس");
  await expect(where).toContainText("صفحة 440");
  await where.click();
  await page.getByLabel("الجزء").selectOption("2");
  await expect(where).toContainText("صفحة 22 · الجزء 2");
  await expect(page.getByTestId("mushaf-page-22")).toBeVisible();
  await page.getByRole("button", { name: "إغلاق" }).click();
  await spot.getByRole("button", { name: "راجعت هذا الموضع" }).click();
  await expect(page.getByText("المواضع المراجعة (1)")).toBeVisible();
  expect(sent).toMatchObject([{ action: "review", surah: 112, ayah: 2, word: 1 }]);
});

test("مسمّع اليوم القرآنيّ: ضغطة الموضع هي ضغطة العدّ، والتوقّف يوقف التظليل", async ({ page }) => {
  await setup(page, { isListener: true }, { spots: [], today: [] });
  await page.route("**/api/listener", (r) => r.fulfill({ json: { listenerId: "user-1", dayId: "d1", hafiz: [{ id: "h1", name: "حافظ تجريبي", pages: 30, memorized: [], hizbs: [{ hizb: 60, juz: 30, surah: 87, ayah: 1, ranges: [[591, 604]] }], events: [] }] } }));
  const events: { type: string; payload: { text?: string; targetId?: string } }[] = [];
  await page.route("**/api/listener/events", (r) => { events.push(...(r.request().postDataJSON() as { events: typeof events }).events); return r.fulfill({ json: { rejected: [] } }); });
  await page.goto("/listener");
  await page.getByTestId("listener-hafiz").click();
  await page.getByTestId("open-mushaf").click();
  await expect(page.getByTestId("mushaf-where")).toContainText("صفحة 591");
  await word(page, 87, 1, 1).click();
  await page.getByTestId("mark-HESITATION").click();
  await word(page, 87, 2, 1).click();
  await expect(page.getByTestId("mushaf").getByRole("status")).toHaveText("الحزب 60 · الأخطاء 1 · الشكوك 1");
  await word(page, 87, 2, 1).click();
  await expect(page.getByTestId("mushaf").getByRole("status")).toHaveText("الحزب 60 · الأخطاء 1 · الشكوك 0");
  await page.getByTestId("mark-ERROR").click();
  for (const a of [3, 4, 5]) await word(page, 87, a, 1).click();
  await expect(page.getByTestId("mushaf").getByRole("status")).toContainText("توقّف الحزب 60");
  await word(page, 87, 6, 1).click();
  await page.getByTestId("mushaf").getByRole("button", { name: "إغلاق" }).click();
  await expect(page.getByTestId("errors").locator("b")).toHaveText("4 من 4");
  expect(events.filter((e) => e.type === "ERROR").map((e) => e.payload.text)).toEqual(["87:1:1", "87:3:1", "87:4:1", "87:5:1"]);
});

for (const [locale, text] of [["ru", "Страница 604 · Джуз 30"], ["en", "Page 604 · Juz 30"]] as const)
  test(`المصحف بلغة ${locale}`, async ({ page }) => {
    await setup(page, { isListener: true }, { spots: [], today: [] }, locale);
    await page.route("**/api/listener", (r) => r.fulfill({ json: { listenerId: "user-1", dayId: "d1", hafiz: [{ id: "h1", name: "Test", pages: 1, memorized: [], hizbs: [{ hizb: 60, juz: 30, surah: 112, ayah: 1, ranges: [[604, 604]] }], events: [] }] } }));
    await page.goto("/listener");
    await page.getByTestId("listener-hafiz").click();
    await page.getByTestId("open-mushaf").click();
    await expect(page.getByTestId("mushaf-where")).toContainText(text);
    expect(await page.getByTestId("mushaf").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });
