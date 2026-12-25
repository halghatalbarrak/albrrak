/** E2E — شاشة المسجد تتبدّل وحدها عند حدّ العرض، وصفحة الإدارة و«الصور والمواسم» على عرض 360. كلّ الطلبات مُزوَّرة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });
const ASR = Date.parse("2026-12-30T12:24:00Z"); // 15:24 بمكّة
const PIC = "/brand/display-mosque-bg.webp", PIC2 = "/brand/display-home-bg.webp";
const plan = (urls: string[], ads: object[] = [], perView = 1) => ({ images: urls.map((url) => ({ url, durationSec: null })), ads, perView, durationSec: 10, slot: "DEFAULT", year: null });
const ranking = ["سعد أحمد المثال", "عمر خالد المثال", "فهد ناصر المثال", "بدر سامي المثال", "زيد ماجد المثال", "أنس طارق المثال"].map((name, i) => ({ rank: i + 1, name, points: 900 - i * 70, badges: i < 2 ? ["🏅"] : [] }));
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
  const start = ASR - 32_000;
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

async function login(page: Page) {
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name: "مدير تجريبي", roles: ["SUPER_ADMIN"], muddakirStaff: [], student: null } }));
  await page.route("**/api/admin/display", (r) => r.fulfill({ json: { screens: [{ id: "s1", kind: "MOSQUE", nameAr: "مسجد التجربة", studentId: null, active: true, hasActiveToken: true, copy: "ready" }], programs: [], deleted: 0 } }));
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test("الإدارة: على الشاشة الآن، والجدول، والاستعراض كما ستظهر", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await login(page);
  const now = Date.now();
  await page.route("**/api/admin/display/today?*", (r) => r.fulfill({ json: {
    now: { show: "ASR", untilMs: now + 3_600_000 }, images: plan([PIC]), holiday: null,
    today: [{ show: "ASR", startMs: now - 3_600_000, endMs: now + 3_600_000 }, { show: "MAGHRIB", startMs: now + 3_600_000, endMs: now + 9_000_000 }] } }));
  let asked = "";
  await page.route("**/api/admin/display/preview?*", (r) => { asked = new URL(r.request().url()).search; return r.fulfill({ json: payload(ASR + 1000) }); });
  await page.goto("/admin/display");
  await expect(page.getByTestId("now")).toHaveText("إنجاز حلقات العصر ومنافستها");
  await expect(page.getByRole("link", { name: /^استعراض/ })).toHaveCount(5); // الآن + أربعة أوقات
  await expect(page.getByRole("button", { name: "نسخ رابط الشاشة" })).toBeVisible();
  await expect(page.getByRole("link", { name: "الصور والمواسم" })).toHaveAttribute("href", "/admin/display/images?screen=s1");
  expect(await fits(page)).toBe(true);

  await page.getByRole("link", { name: "استعراض: إنجاز حلقات العصر ومنافستها" }).click();
  await expect(page.getByTestId("tv").getByText("مراقي · حلقات العصر")).toBeVisible();
  expect(asked).toContain("what=ASR");
  const box = (await page.getByTestId("tv").boundingBox())!;
  expect(Math.abs(box.width / box.height - 16 / 9)).toBeLessThan(0.02);
  await page.getByRole("button", { name: "رجوع" }).click();
  await expect(page.getByTestId("now")).toBeVisible();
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
  await page.goto("/admin/display/images?screen=s1");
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
