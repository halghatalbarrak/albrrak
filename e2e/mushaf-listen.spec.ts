/** الاستماع في المصحف: التتابع والتكرار والتظليل والتقليب والانقطاع. الصوت صمتٌ قصير والبيانات وهميّة. */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const FONT = readFileSync("node_modules/next/dist/compiled/@vercel/og/noto-sans-v27-latin-regular.ttf");
/** صمتٌ (WAV، 8 بت) بهذه المدّة. */
function silence(ms: number): Buffer {
  const size = 8 * ms, b = Buffer.alloc(44 + size, 128);
  b.write("RIFF", 0); b.writeUInt32LE(36 + size, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(size, 40);
  return b;
}
async function setup(page: Page, ms = 250) {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.context().addCookies([{ name: "albrrak.locale", value: "ar", domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/mushaf/v4/*.woff2*", (r) => r.fulfill({ body: FONT, headers: { "access-control-allow-origin": "*" } }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "طالب تجريبي", roles: ["STUDENT"], muddakirStaff: [] } }));
  await page.route("**/api/mushaf/marks**", (r) => r.fulfill({ json: { spots: [{ surah: 111, ayah: 5, word: 1, page: 603, kind: "ERROR", times: 1, last: "2026-01-19", reviewed: null }], today: [] } }));
  const net = { down: false, asked: [] as string[] };
  await page.route("https://everyayah.com/**", (r) => {
    net.asked.push(new URL(r.request().url()).pathname.replace("/data/", ""));
    return net.down ? r.abort() : r.fulfill({ body: silence(ms), contentType: "audio/wav" });
  });
  await page.goto("/me/weakness");
  return net;
}
const spot = (page: Page, name: string) => page.getByTestId("mistake-spot").getByRole("button", { name, exact: true });
const reading = (page: Page) => page.locator('[class*="reading"]').first();
const listen = (page: Page) => page.getByTestId("listen");

test("«استمع» على موضع الخطأ: يفتح ويقرأ آيته مظلَّلة، والقارئ يُحفظ", async ({ page }) => {
  const net = await setup(page, 1500);
  await spot(page, "استمع").click();
  await expect(reading(page)).toHaveAttribute("data-s", "111");
  await expect(listen(page)).toContainText("المسد · الآية 5");
  expect(net.asked[0]).toBe("Minshawy_Teacher_128kbps/111005.mp3");
  await listen(page).getByRole("button", { name: "الإعدادات" }).click();
  await listen(page).getByLabel("القارئ").selectOption("husary");
  await expect.poll(() => net.asked.at(-1)).toBe("Husary_128kbps/111005.mp3");
  expect(await page.getByTestId("mushaf").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByTestId("mushaf").getByRole("button", { name: "إغلاق" }).click();
  await page.reload();
  await spot(page, "استمع").click();
  await expect.poll(() => net.asked.at(-1)).toBe("Husary_128kbps/111005.mp3");
});

test("المقطع من آيةٍ إلى آية: التكرار والتتابع وتقليب الصفحة، ثمّ يقف", async ({ page }) => {
  const net = await setup(page);
  await spot(page, "افتح الموضع").click();
  await expect(page.getByTestId("mushaf-where")).toContainText("صفحة 603");
  expect(net.asked).toEqual([]); // لا صوت بلا ضغطة
  await page.getByTestId("listen-toggle").click();
  await listen(page).getByRole("button", { name: "الإعدادات" }).click();
  await listen(page).getByLabel("إلى — السورة").selectOption("112");
  await listen(page).getByLabel("تكرار الآية").selectOption("3");
  await page.getByTestId("listen-play").click();
  await expect(page.getByTestId("mushaf-where")).toContainText("صفحة 604");
  await expect(reading(page)).toHaveAttribute("data-s", "112");
  await expect(page.getByTestId("listen-play")).toHaveText("تشغيل");
  expect([...new Set(net.asked)]).toEqual(["Minshawy_Teacher_128kbps/111005.mp3", "Minshawy_Teacher_128kbps/112001.mp3"]);
});

test("الضغط على آيةٍ يقرأ منها، والمهلة للترديد، والسابق والتالي والإيقاف", async ({ page }) => {
  await setup(page, 400);
  await spot(page, "افتح الموضع").click();
  await page.getByTestId("listen-toggle").click();
  await listen(page).getByRole("button", { name: "الإعدادات" }).click();
  await listen(page).getByLabel("مهلة للترديد بعد كل آية").selectOption("3");
  await listen(page).getByRole("button", { name: "الإعدادات" }).click();
  await page.locator('[data-s="110"][data-a="2"][data-w="1"]').click();
  await expect(listen(page)).toContainText("النصر · الآية 2 · ردّد الآن");
  await listen(page).getByRole("button", { name: "التالي" }).click();
  await expect(listen(page)).toContainText("النصر · الآية 3");
  await listen(page).getByRole("button", { name: "السابق" }).click();
  await expect(listen(page)).toContainText("النصر · الآية 2");
  await page.getByTestId("listen-play").click();
  await expect(page.getByTestId("listen-play")).toHaveText("تشغيل");
});

test("انقطاع الإنترنت: رسالةٌ واضحة، والمصحف يعمل، والمتابعة من الآية نفسها", async ({ page }) => {
  const net = await setup(page, 1500);
  net.down = true;
  await spot(page, "استمع").click();
  await expect(listen(page).getByRole("alert")).toContainText("انقطع الصوت. تحقّق من الإنترنت");
  await page.getByRole("button", { name: "الوجه السابق" }).click();
  await expect(page.getByTestId("mushaf-page-602")).toBeVisible();
  net.down = false;
  await page.getByTestId("listen-play").click();
  await expect(reading(page)).toHaveAttribute("data-s", "111");
  await expect(page.getByTestId("mushaf-where")).toContainText("صفحة 603");
});
