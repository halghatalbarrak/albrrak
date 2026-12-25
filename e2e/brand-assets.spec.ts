/** صور المنصّة: بطاقة الباب، وخريطة «رحلتي»، والأوسمة، والفانوس، وصفحة الاستبدال. بيانات وهميّة. */
import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });
const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" } });
const st = (i: number, now: number) => ({ state: i < now ? "DONE" : i === now ? "CURRENT" : "LOCKED", stars: i < now ? i % 4 : 0, span: { from: { surah: 78, ayah: i + 1 }, to: { surah: 78, ayah: i + 3 } }, ...(i === now ? { progress: { done: 3, total: 8 } } : {}) });
const MAPS = { maps: [{ program: "MARAQI", stage: "المرحلة الأولى", stageNo: null, stations: Array.from({ length: 30 }, (_, i) => st(i, 6)) }] };
const badge = (kind: string, code: string, nameAr: string) => ({ kind, code, nameAr, descAr: "شرط تجريبي", emoji: "🎯", category: "REGULARITY", earnedAt: "2026-05-10" });
const JOURNEY = {
  streak: { current: 5, longest: 12 }, points: { balance: 340, week: 25, last: null }, motivations: [], justAwarded: [], roadmaps: [],
  badges: { earned: [badge("STREAK_DAYS", "A", "أسبوع كامل"), badge("FIRST_DAY", "B", "أوّل يوم")], upcoming: [badge("HIFZ_KHATM", "C", "ختم الحفظ"), badge("TATHBIT_CERTIFICATE", "D", "شهادة التثبيت")] },
};

async function login(page: Page, roles: string[], locale = "ar") {
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (k: string) { return k.startsWith("sb-") && k.endsWith("-auth-token") ? s : orig.call(this, k); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", roles, muddakirStaff: [], student: roles.includes("STUDENT") ? { id: "s1" } : null } }));
  await page.route("**/api/khatm?*", (r) => r.fulfill({ json: { me: { kind: "NO_TRACK", donePct: 0 } } }));
  await page.route("**/api/me/journey", (r) => r.fulfill({ json: JOURNEY }));
  await page.route("**/api/journey-map?*", (r) => r.fulfill({ json: MAPS }));
  await page.route("**/api/guardian/children", (r) => r.fulfill({ json: { children: [], pendingEventsCount: 0, pendingMarketCount: 0 } }));
}
/** لا تمرير أفقيّ، ولا صورة مكسورة بعد إظهارها كلّها. */
async function sound(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.evaluate(() => { for (const i of document.images) i.loading = "eager"; });
  await expect.poll(() => page.evaluate(() => [...document.images].filter((i) => i.offsetParent && !(i.complete && i.naturalWidth > 0)).map((i) => i.currentSrc || i.src))).toEqual([]);
}

for (const width of [390, 1300]) for (const locale of ["ar", "en"]) {
  test(`«رحلتي» ${width} ${locale}: المحطات والدبّوس والصناديق والأوسمة، والطريق لا ينعكس`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await login(page, ["STUDENT"], locale);
    await page.goto("/me/journey");
    const map = page.getByTestId("journey-map"), stations = map.getByTestId("journey-station");
    await expect(stations).toHaveCount(24, { timeout: 15_000 });
    await expect(map.getByTestId("journey-pin")).toHaveCount(1);
    await expect(map.getByTestId("journey-chest")).toHaveCount(4);
    await expect(map.locator('[data-testid="journey-chest"][data-open]')).toHaveCount(1);
    await expect(page.getByTestId("section-hero")).toHaveCount(0);
    const [a, b] = [(await stations.nth(0).boundingBox())!, (await stations.nth(1).boundingBox())!];
    expect(b.x).toBeGreaterThan(a.x); // الثانية يمين الأولى في كلّ لغة
    expect(b.y).toBeLessThan(a.y);
    // dispatchEvent: المحطّة الحاليّة تنبض فلا «تستقرّ».
    await stations.nth(3).dispatchEvent("click");
    await expect(page.getByTestId("journey-info")).toContainText("3");
    await expect(page.getByTestId("journey-info")).not.toContainText(/حزب|hizb/i);
    await page.keyboard.press("Escape");
    await page.getByTestId("journey-parts").getByRole("button").last().click();
    await expect(stations).toHaveCount(6);
    await expect(map.getByTestId("journey-chest")).toHaveCount(2);
    const icons = page.getByTestId("badge-icon");
    await expect(icons).toHaveCount(4);
    expect(await icons.evaluateAll((x) => x.map((e) => [e.tagName, getComputedStyle(e).filter !== "none"]))).toEqual([["IMG", false], ["IMG", false], ["IMG", true], ["SPAN", true]]);
    await sound(page);
  });

  test(`بطاقة الباب ${width} ${locale}: مرّةً واحدة، وصورتها ظاهرة`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await login(page, ["SUPER_ADMIN"], locale);
    for (const [path, door] of [...(width > 640 ? [["/admin/unified", "unified"]] : []), ["/admin/circles", "circles"], ["/admin/students", "students"], ["/admin/report", "reports"], ["/admin/hasad", "harvest"], ["/programs/maraqi", "curricula"], ["/admin/economy", "points"], ["/admin/market", "market"], ["/admin/events", "events"], ["/admin/muddakir", "muddakir"], ["/admin/display", "mosqueScreen"], ["/guardian", "family"], ["/messages", "messages"], ["/admin/lists", "settings"]]) {
      await page.goto(path!);
      const hero = page.getByTestId("section-hero");
      await expect(hero, path).toHaveCount(1, { timeout: 15_000 });
      await expect(hero).toHaveAttribute("data-door", door!);
      expect((await hero.boundingBox())!.height).toBeGreaterThanOrEqual(92);
      await sound(page);
    }
  });
}

test("من يقلّل الحركة لا تتحرّك له المحطّة ولا الدبّوس", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page, ["STUDENT"]);
  await page.goto("/me/journey");
  const pin = page.getByTestId("journey-pin");
  await expect(pin).toBeVisible({ timeout: 15_000 });
  for (const x of [pin, page.locator('[data-state="CURRENT"]')]) expect(await x.evaluate((e) => getComputedStyle(e).animationName)).toBe("none");
});

test("تعذّر الخريطة: رسالةٌ وإعادة محاولة", async ({ page }) => {
  await login(page, ["STUDENT"]);
  let ok = false;
  await page.route("**/api/journey-map?*", (r) => r.fulfill(ok ? { json: MAPS } : { status: 500, json: {} }));
  await page.goto("/me/journey");
  const alert = page.getByRole("alert").filter({ hasText: "تعذّر تحميل الخريطة" });
  await expect(alert).toBeVisible({ timeout: 15_000 });
  ok = true;
  await alert.getByRole("button").click();
  await expect(page.getByTestId("journey-map")).toBeVisible();
});

test("«صور المنصة» على 390: بطاقةٌ لكلّ صورة، والاستبدال والتنبيه والإعادة", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, ["SUPER_ADMIN"]);
  let replaced = false;
  const calls: string[] = [];
  const row = (key: string, src: string, w: number, h: number) => ({ key, src, width: w, height: h, needWidth: w, needHeight: h, replaced: key === "journey.pin" && replaced });
  await page.route("**/api/admin/brand-assets", (r) => {
    const method = r.request().method(); calls.push(method);
    if (method === "POST") { replaced = true; return r.fulfill({ json: { opaque: true } }); }
    if (method === "DELETE") { replaced = false; return r.fulfill({ json: { ok: true } }); }
    return r.fulfill({ json: { assets: [row("section.market", "/brand/sections/s3d-7.webp", 960, 540), row("journey.map", "/brand/journey/jmap.webp", 900, 1600), row("journey.pin", "/brand/journey/pin.webp", 256, 256)] } });
  });
  await page.goto("/admin/brand-images");
  const cards = page.getByTestId("brand-card");
  await expect(cards).toHaveCount(3, { timeout: 15_000 });
  await expect(page.getByText("تذكير: لا تضع صورةً فيها إنسان أو حيوان")).toBeVisible();
  await expect(page.getByRole("button", { name: "أعد الأصلية" })).toHaveCount(0);
  await cards.nth(2).locator("input[type=file]").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: Buffer.from("x") });
  await expect(cards.nth(2).getByRole("status")).toContainText("ليست بخلفية شفافة");
  await cards.nth(2).getByRole("button", { name: "أعد الأصلية" }).click();
  await expect(cards.nth(2).getByRole("status")).toContainText("عادت الصورة الأصلية");
  expect(calls).toEqual(expect.arrayContaining(["POST", "DELETE"]));
  await sound(page);
});

test("«صور المنصة» لغير المشرف العام: لا صور", async ({ page }) => {
  await login(page, ["CIRCLE_MANAGER"]);
  await page.route("**/api/admin/brand-assets", (r) => r.fulfill({ status: 403, json: { error: "x" } }));
  await page.goto("/admin/brand-images");
  await expect(page.getByText("هذه الصفحة للمشرف العام وحده.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("brand-card")).toHaveCount(0);
});

test("شاشة المسجد: الفانوس في النصيحة المكتوبة وحدها، وصور أوسمة الأوائل", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const at = Date.parse("2026-12-30T12:40:00Z");
  const base = { kind: "MOSQUE", nameAr: "مسجد تجريبي", refreshSec: 180, background: null, serverNowMs: at, build: "", hijriAdjust: 0, slides: [] };
  const seg = (show: string | null, plan: object | null) => [{ startMs: at, endMs: at + 7.2e6, show, plan }];
  const plan = { images: [], ads: [{ url: null, text: "نصيحة تجريبية", everyN: 1, durationSec: null }], perView: 1, durationSec: 20 };
  let body: object = { ...base, segments: seg(null, plan), shows: {} };
  await page.route("**/api/display/tok", (r) => r.fulfill({ json: body }));
  await page.goto("/display/tok");
  const lantern = page.getByTestId("tv-lantern");
  await expect(lantern).toBeVisible({ timeout: 15_000 });
  expect(Math.abs((await lantern.boundingBox())!.height - 129.6)).toBeLessThan(2); // 12% من ارتفاع الشاشة
  await sound(page);
  body = { ...base, segments: seg("ASR", null), shows: { ASR: [{ type: "program", programNameAr: "مراقي", durationSec: 20, ranking: [{ rank: 1, name: "طالب تجريبي", circle: null, points: 90, badges: [{ nameAr: "أوّل يوم", emoji: "🌱", kind: "FIRST_DAY" }, { nameAr: "شهادة", emoji: "📜", kind: "TATHBIT_CERTIFICATE" }] }] }] } };
  await page.reload();
  await expect(page.getByTestId("badge-icon")).toHaveCount(2, { timeout: 15_000 });
  await expect(page.locator("img[data-testid=badge-icon]")).toHaveCount(1);
  await expect(lantern).toHaveCount(0);
  await sound(page);
});
