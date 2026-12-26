/** E2E — شاشة المسجد تتبدّل وحدها عند حدّ العرض، وصفحة الإدارة و«الصور والمواسم» على عرض 360. كلّ الطلبات مُزوَّرة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });
const ASR = Date.parse("2026-12-30T12:24:00Z"); // 15:24 بمكّة
const PIC = "/brand/hero-rehal.webp", PIC2 = "/brand/display-home-bg.webp";
const plan = (urls: string[], ads: object[] = [], perView = 1) => ({ images: urls.map((url) => ({ url, durationSec: null })), ads, perView, durationSec: 10, slot: "DEFAULT", year: null });
const ranking = ["سعد أحمد المثال", "عمر خالد المثال", "فهد ناصر المثال", "بدر سامي المثال", "زيد ماجد المثال", "أنس طارق المثال"].map((name, i) => ({ rank: i + 1, name, points: 900 - i * 70, badges: i < 2 ? [{ nameAr: "وسام", emoji: "🏅" }] : [] }));
const payload = (serverNowMs: number, over: object = {}) => ({
  kind: "MOSQUE", nameAr: "مسجد التجربة", refreshSec: 180, background: null, serverNowMs, build: "b1", hijriAdjust: 0, slides: [],
  segments: [
    { startMs: ASR - 7_200_000, endMs: ASR, show: null, plan: plan([PIC, PIC2], [{ url: null, text: "درسٌ بعد العشاء", durationSec: 10, everyN: 2 }]) },
    { startMs: ASR, endMs: ASR + 7_200_000, show: "ASR", plan: null },
  ],
  shows: { ASR: [{ type: "program", programNameAr: "مراقي · حلقات العصر", durationSec: 20, ranking }, { type: "circles", titleAr: "منافسة حلقات العصر", durationSec: 20, circles: [{ rank: 1, name: "حلقة الصفا", average: 420, students: 9 }, { rank: 2, name: "حلقة المروة", average: 310, students: 12 }] }] }, ...over,
});

test("التلفاز: صورٌ ثمّ إعلانٌ ثمّ حلقات العصر عند العصر، بلا تحديثٍ يدويّ ولو كانت ساعته خاطئة", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const wrong = Date.parse("2020-01-01T00:00:00Z"); // ساعة الجهاز
  await page.clock.install({ time: wrong });
  let down = false;
  const start = ASR - 30_000; // بداية دورة الصور: الشريحة من الساعة، فيتّفق التلفاز والبثّ المباشر
  await page.route("**/api/display/tok", async (r) => (down ? r.abort() : r.fulfill({ json: payload(start) })));
  await page.goto("/display/tok");
  const tv = page.getByTestId("tv");
  await expect(tv.locator("img").last()).toHaveAttribute("src", PIC);
  down = true; // انقطع الاتّصال: تكمل الشاشة وحدها
  await page.clock.runFor(10_500);
  await expect(tv.locator("img").last()).toHaveAttribute("src", PIC2);
  await page.clock.runFor(10_000);
  await expect(tv.getByText("درسٌ بعد العشاء")).toBeVisible();
  await expect(tv.getByText("مراقي · حلقات العصر")).toHaveCount(0);
  await page.clock.runFor(13_000);
  await expect(tv.getByText("مراقي · حلقات العصر")).toBeVisible();
  await page.clock.runFor(20_500);
  await expect(tv.getByText("منافسة حلقات العصر")).toBeVisible();
});

const DAY = 86_400_000, at = (hhmm: string, d = 0) => Date.parse(`2026-12-26T${hhmm}:00+03:00`) + d * DAY;
const prayers = [0, 1, 2].map((d) => ({ day: `2026-12-${26 + d}`, at: { FAJR: at("05:42", d), SUNRISE: at("07:03", d), DHUHR: at("12:24", d), ASR: at("15:28", d), MAGHRIB: at("17:46", d), ISHA: at("19:16", d) } }));
const board = (nowMs: number, p: object) => ({ ...payload(nowMs), nameAr: "حلقات مسجد البراك", prayers, shows: {}, segments: [{ startMs: at("00:00"), endMs: at("00:00", 2), show: null, plan: p }] });

test("الشاشة الافتراضيّة: الساعة والصلاة القادمة والمواقيت والإعلان، ثمّ الصورة، ثمّ تعود", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const text = "التسجيل في الحلقات مفتوح، راجعوا الإدارة بعد صلاة المغرب", ad = { url: null, text, durationSec: 10, everyN: 1 };
  const open = async (hhmm: string, p: object) => { await page.clock.install({ time: at(hhmm) }); await page.unroute("**/api/display/tok"); await page.route("**/api/display/tok", (r) => r.fulfill({ json: board(at(hhmm), p) })); await page.goto("/display/tok"); };
  await open("15:05", plan([], [ad]));
  const tv = page.getByTestId("tv-board"), next = page.getByTestId("tv-next");
  await expect(tv).toContainText("السبت 17 رجب 1448");
  await expect(tv).toContainText("3:05");
  await expect(next).toHaveText("الصلاة القادمةالعصربعد 23 دقيقة");
  await expect(tv.locator("[data-next]")).toHaveText("العصر3:28");
  await expect(page.getByTestId("tv-bar")).toContainText(text);
  for (const el of [next, page.getByTestId("tv-bar"), ...(await tv.locator("li").all())]) {
    await expect(el).toBeInViewport({ ratio: 1 });
    expect(await el.evaluate((x) => x.scrollWidth <= x.clientWidth + 1)).toBe(true);
  }
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/board.png` });
  await page.clock.runFor(61_000);
  await expect(next).toContainText("بعد 22 دقيقة"); // وحدها، عند الدقيقة

  await open("19:20", plan([PIC2]));
  await expect(next).toHaveText("الصلاة القادمةالفجربعد 10 ساعات و22 دقيقة"); // بعد العشاء: فجر الغد
  await expect(page.getByTestId("tv-bar")).toHaveCount(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/board-night.png` });
  await page.clock.runFor(20_500);
  await expect(page.getByTestId("tv").locator("img").last()).toHaveAttribute("src", PIC2);
  await page.clock.runFor(10_000);
  await expect(tv).toBeVisible();
});

const students = (n: number, from = 1) => Array.from({ length: n }, (_, i) => ({ rank: from + i, name: `طالب ${from + i}`, circle: `حلقة ${from + i}`, points: 900 - (from + i) * 10, badges: [] }));
const only = (r: object[]) => payload(ASR, { shows: { ASR: [{ type: "program", programNameAr: "مراقي · حلقات العصر", durationSec: 20, ranking: r }] } });

test("أكثر من 30: المنصّة ثابتة والقائمة تتبدّل كلّ 8 ثوانٍ حتى يظهر الجميع", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.clock.install({ time: ASR });
  await page.route("**/api/display/tok", (r) => r.fulfill({ json: only(students(35)) }));
  await page.goto("/display/tok");
  const tv = page.getByTestId("tv"), rows = page.getByTestId("tv-row"), podium = page.getByTestId("tv-podium"), pager = page.getByTestId("tv-pager");
  await expect(tv).toHaveAttribute("data-look", "asr");
  const seen: string[] = [];
  for (let p = 1; p <= 5; p++) {
    await expect(pager).toContainText(`صفحة ${p} من 5`);
    for (const n of [1, 2, 3]) await expect(podium.getByText(`طالب ${n}`, { exact: true })).toBeInViewport({ ratio: 1 });
    for (const row of await rows.all()) await expect(row).toBeInViewport({ ratio: 1 });
    await expect(pager).toBeInViewport({ ratio: 1 });
    seen.push(...(await rows.locator("b:first-child").allInnerTexts()));
    await page.clock.runFor(8_050);
  }
  expect(seen).toEqual(students(32, 4).map((r) => r.name));
  await expect(pager).toContainText("صفحة 1 من 5");
});

for (const n of [1, 2, 3])
  test(`من له نقاطٌ ${n}: المنصّة بعددهم وبلا قائمة`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.clock.install({ time: ASR });
    await page.route("**/api/display/tok", (r) => r.fulfill({ json: only(students(n)) }));
    await page.goto("/display/tok");
    await expect(page.getByTestId("tv-podium").locator("> div")).toHaveCount(n);
    await expect(page.getByTestId("tv-row")).toHaveCount(0);
    await expect(page.getByTestId("tv-pager")).toHaveCount(0);
  });

for (const viewport of [{ width: 360, height: 780 }, { width: 780, height: 360 }])
  test(`استعراض الإدارة على جوال ${viewport.width}: الشاشة كاملةً وأزرار التنقّل بلا انتظار`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await login(page);
    await page.route("**/api/admin/display/preview?*", (r) => r.fulfill({ json: only(students(20)) }));
    await page.goto("/admin/display/preview?what=ASR");
    const nav = page.getByTestId("preview-nav"), pager = page.getByTestId("tv-pager");
    await expect(nav).toContainText("الشاشة 1 من 3");
    await nav.getByRole("button", { name: "التالي" }).click();
    await expect(pager).toContainText("صفحة 2 من 3");
    await nav.getByRole("button", { name: "السابق" }).click();
    await nav.getByRole("button", { name: "السابق" }).click();
    await expect(pager).toContainText("صفحة 3 من 3");
    await expect(nav).toContainText("الشاشة 3 من 3");
    for (const x of [page.getByTestId("tv"), nav]) await expect(x).toBeInViewport({ ratio: 0.99 });
    const box = (await page.getByTestId("tv").boundingBox())!;
    expect(Math.abs(box.width / box.height - 16 / 9)).toBeLessThan(0.02);
    expect(await fits(page)).toBe(true);
  });

async function login(page: Page) {
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name: "مدير تجريبي", roles: ["SUPER_ADMIN"], muddakirStaff: [], student: null } }));
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test("الإدارة: الشاشات الأربع واستعراضها، ورابطٌ واحدٌ ثابت", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await login(page);
  const now = Date.now();
  await page.route("**/api/admin/display", (r) => r.fulfill({ json: r.request().method() === "POST" ? { token: "fixed-token" } : {
    serverNowMs: now, now: { show: "ASR", untilMs: now + 3_600_000 }, next: { show: "MAGHRIB", atMs: now + 3_600_000 }, images: plan([PIC]),
    today: [{ show: "ASR", startMs: now - 3_600_000, endMs: now + 3_600_000 }, { show: "MAGHRIB", startMs: now + 3_600_000, endMs: now + 9_000_000 }] } }));
  let asked = "";
  let live = payload(ASR - 30_000);
  await page.route("**/api/admin/display/preview?*", (r) => { asked = new URL(r.request().url()).search; return r.fulfill({ json: asked.includes("NOW") ? live : payload(ASR + 1000) }); });
  await page.goto("/admin/display");
  await expect(page.getByTestId("now")).toHaveText("حلقات العصر");
  await expect(page.getByTestId("next")).toContainText("حلقات المغرب");
  // البثّ المباشر يعمل وحده، والضغط يملأ به الشاشة ثمّ يعود.
  const liveView = page.getByTestId("live");
  await expect(liveView.locator("img").last()).toHaveAttribute("src", PIC);
  await expect(page.getByTestId("thumb")).toHaveCount(4);
  await page.getByRole("button", { name: "تكبير البثّ المباشر" }).click();
  await expect(liveView).toHaveAttribute("data-full", "true");
  expect(await liveView.boundingBox()).toEqual({ x: 0, y: 0, width: 360, height: 780 });
  await page.getByRole("button", { name: "إغلاق" }).click();
  await expect(liveView).not.toHaveAttribute("data-full", "true");
  live = payload(ASR + 1000);
  await expect(page.getByRole("link", { name: /^استعراض: / })).toHaveCount(4);
  await expect(page.getByRole("link", { name: "الإعدادات" })).toHaveAttribute("href", "/admin/display/images");
  await page.getByRole("button", { name: "نسخ رابط الشاشة" }).click();
  await expect(page.getByText(/\/display\/fixed-token$/)).toBeVisible();
  expect(await fits(page)).toBe(true);

  await page.getByRole("link", { name: "استعراض: حلقات العصر" }).click();
  await page.waitForURL(/display\/preview/);
  await expect(page.getByTestId("tv").getByText("مراقي · حلقات العصر")).toBeVisible();
  expect(asked).toContain("what=ASR");
  const box = (await page.getByTestId("tv").boundingBox())!;
  expect(Math.abs(box.width / box.height - 16 / 9)).toBeLessThan(0.02);
  await page.getByRole("button", { name: "رجوع" }).click();
  await expect(liveView.getByText("مراقي · حلقات العصر")).toBeVisible();
});

test("التلفاز والبثّ المباشر على الشريحة نفسها وإن فُتحا في وقتين", async ({ browser, baseURL }) => {
  const src = async (openedAt: number, wait: number) => {
    const page = await browser.newPage({ baseURL });
    await page.clock.install({ time: openedAt });
    await page.route("**/api/display/tok", (r) => r.fulfill({ json: payload(openedAt) }));
    await page.goto("/display/tok");
    await expect(page.getByTestId("tv").locator("img").last()).toHaveAttribute("src", /brand/);
    await page.clock.runFor(wait);
    const out = await page.getByTestId("tv").locator("img").last().getAttribute("src");
    await page.close();
    return out;
  };
  const t = ASR - 3_600_000;
  expect(await src(t, 13_000)).toBe(PIC2);
  expect(await src(t + 12_000, 1_000)).toBe(PIC2);
});

test("الصور والمواسم: العام، وصلوات الصورة، وتاريخ الاختبارات، والنسخ من عامٍ سابق", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await login(page);
  const image = (id: string, slot: string, year: number | null, more: object = {}) => ({ id, year, slot, imageUrl: PIC, textAr: null, hidden: false, durationSec: null, prayers: [], everyN: null, startsOn: null, endsOn: null, ...more });
  const sent: Record<string, unknown>[] = [];
  await page.route("**/api/admin/display/library**", (r) => {
    if (r.request().method() === "POST") { sent.push(r.request().postDataJSON() as Record<string, unknown>); return r.fulfill({ json: { ok: true, copied: 2 } }); }
    const year = Number(new URL(r.request().url()).searchParams.get("year") ?? 1448);
    return r.fulfill({ json: { year, currentYear: 1448, hijriDay: "2026-12-30", adjust: 0, view: { perView: 1, durationSec: 20 }, dates: [], shownSlot: "DEFAULT", shownYear: null, counts: { 1448: 2 },
      images: [image("d1", "DEFAULT", null, { prayers: ["ASR"] }), image("d2", "DEFAULT", null), ...(year === 1448 ? [image("a1", "AD", 1448, { imageUrl: null, textAr: "درسٌ بعد العشاء", everyN: 3, startsOn: "2026-12-30", endsOn: "2027-01-05" })] : [])] } });
  });
  await page.goto("/admin/display/images");
  await expect(page.getByRole("radio", { name: /1448/ })).toBeChecked();
  await expect(page.getByRole("radiogroup", { name: "العام الهجريّ" }).getByRole("radio")).toHaveCount(10);
  await page.getByRole("button", { name: /^الصور الافتراضيّة/ }).click();
  const card = page.getByRole("listitem").filter({ has: page.getByRole("group") }).first();
  await expect(card.getByRole("button", { name: "العصر" })).toHaveAttribute("aria-pressed", "true");
  await card.getByRole("button", { name: "المغرب" }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ action: "setImage", id: "d1", patch: { prayers: ["ASR", "MAGHRIB"] } });
  await page.getByRole("button", { name: /^الاختبارات/ }).click();
  await page.getByLabel("من", { exact: true }).first().fill("2027-01-10");
  await page.getByRole("button", { name: "حفظ التاريخ" }).first().click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ action: "setDate", season: "EXAMS", startsOn: "2027-01-10", endsOn: "2027-01-10" });
  expect(await fits(page)).toBe(true);

  await page.getByRole("radio", { name: "1449" }).click();
  await page.getByRole("button", { name: "انسخ من عام سابق" }).click();
  await page.getByRole("button", { name: "انسخ", exact: true }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ action: "copyYear", from: 1448, to: 1449 });
  await expect(page.getByText("نُسخ: 2")).toBeVisible();
});
