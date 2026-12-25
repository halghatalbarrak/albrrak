/** تطبيق الجوال: أيقوناته وشاشة فتحه، والمقدّمة. */
import { expect, test, type Page } from "@playwright/test";

test("الأيقونات: لكلّ ملفّ تعريفٍ مقاساته، وخلفيّتها فاتحةٌ لا شفّافة", async ({ page }) => {
  for (const file of ["/app.webmanifest", "/manifest.webmanifest"]) {
    const m = (await (await page.request.get(file)).json()) as { background_color: string; icons: { src: string; sizes: string; purpose: string }[] };
    expect(m.background_color).toBe("#faf7f2");
    expect(m.icons.map((i) => `${i.sizes} ${i.purpose}`)).toEqual(["192x192 any", "512x512 any", "192x192 maskable", "512x512 maskable"]);
    for (const i of m.icons) expect((await page.request.get(i.src)).headers()["content-type"]).toBe("image/png");
  }
  await page.goto("/login");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", /apple-180\.png/);
  const splash = await page.locator('link[rel="apple-touch-startup-image"]').evaluateAll((l) => l.map((x) => x.getAttribute("href")!));
  expect(splash.length).toBeGreaterThan(15);
  for (const href of splash) expect((await page.request.get(href)).status(), href).toBe(200);
  // أربع زوايا الأيقونة وارتفاع الشعار فيها.
  const look = await page.evaluate(async () => {
    const img = new Image(); img.src = "/icons/icon-512.png"; await img.decode();
    const c = document.createElement("canvas"); c.width = c.height = 512;
    const g = c.getContext("2d")!; g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, 512, 512).data, rows: number[] = [];
    for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) if (d[(y * 512 + x) * 4]! < 210) { rows.push(y); break; }
    return { corner: [...d.slice(0, 4)], tall: (rows.at(-1)! - rows[0]! + 1) / 512 };
  });
  expect(look.corner).toEqual([250, 247, 242, 255]);
  expect(look.tall).toBeGreaterThan(0.58);
  expect(look.tall).toBeLessThan(0.61);
});

/** يفتح الصفحة كأنّها التطبيق المثبَّت. */
async function installed(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { get: () => true }));
  return errors;
}
const intro = (page: Page) => page.locator("#app-intro");

test("المقدّمة: تظهر عند الفتح، وتزول وحدها، ولا تعود عند التنقّل", async ({ page }) => {
  const errors = await installed(page);
  await page.goto("/login");
  await expect(intro(page)).toBeVisible();
  await expect(page.locator("form")).toBeVisible({ timeout: 2000 }); // الصفحة جاهزةٌ تحتها
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await expect(intro(page)).toHaveCount(0, { timeout: 3000 });
  await page.goto("/");
  await expect(page.getByRole("heading").first()).toBeVisible();
  await expect(intro(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("المقدّمة تُتخطّى بلمسة", async ({ page }) => {
  await installed(page);
  await page.goto("/login");
  await intro(page).click({ position: { x: 20, y: 20 } });
  await expect(intro(page)).toHaveCount(0, { timeout: 300 });
});

test("من يقلّل الحركة يرى الشعار ثابتاً", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installed(page);
  await page.goto("/login");
  await expect(page.locator("#app-intro .gold")).toHaveCSS("opacity", "1");
  await expect(page.locator("#app-intro .arches")).toHaveCSS("animation-name", "none");
  await expect(intro(page)).toHaveCount(0, { timeout: 3000 });
});

test("في المتصفّح لا مقدّمة", async ({ page }) => {
  await page.goto("/login");
  await expect(page.locator("form")).toBeVisible();
  await expect(intro(page)).toHaveCount(0);
});
