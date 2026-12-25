/** E2E — شاشة البيت: التلفاز يعرض QR، ووليّ الأمر يمسحه بجواله ويختار ابنه، فتظهر، ثمّ يفكّ الربط. كلّ الطلبات مُزوَّرة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "g1", email: "t@t.t", role: "authenticated" } });
const PAIR = "pair-code-for-the-demo-tv-1234567";
const DOT = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const home = {
  kind: "HOME", nameAr: "سعد أحمد المثال", refreshSec: 60, background: null, serverNowMs: Date.parse("2026-12-30T15:00:00Z"), build: "b",
  slides: [{ type: "home", programNameAr: "مراقي", durationSec: 20, son: { name: "سعد أحمد المثال", points: 640, rank: 2, streak: 4, motivation: null, badges: [] },
    top: [{ rank: 1, name: "عمر خالد المثال", points: 700, isSon: false }, { rank: 2, name: "سعد أحمد المثال", points: 640, isSon: true }] }],
};
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test("التلفاز: رمز QR، ثمّ شاشة الابن بعد الربط، ثمّ الرمز بعد فكّه", async ({ page }) => {
  await page.clock.install();
  let status = 204, made = 0;
  const seen: (string | undefined)[] = [];
  await page.route("**/api/tv", (r) => {
    seen.push(r.request().headers()["x-tv-token"]);
    if (r.request().method() === "POST") { made++; return r.fulfill({ json: { token: `tv-${made}`, qr: DOT, pairUntil: "" } }); }
    return status === 200 ? r.fulfill({ json: home }) : r.fulfill({ status });
  });
  await page.goto("/tv");
  await expect(page.getByTestId("tv-qr")).toBeVisible();
  await expect.poll(async () => { await page.clock.runFor(6_000); return seen.at(-1); }).toBe("tv-1");
  status = 200;
  await page.clock.runFor(6_000);
  await expect(page.getByTestId("tv").getByText("سعد أحمد المثال").first()).toBeVisible();
  // إعادة التشغيل لا تطلب ربطاً جديداً.
  await page.reload();
  await expect(page.getByTestId("tv")).toBeVisible();
  expect(made).toBe(1);
  status = 410;
  await page.clock.runFor(62_000);
  await expect(page.getByTestId("tv-qr")).toBeVisible();
  expect(made).toBe(2);
});

test("وليّ الأمر على 360: يمسح الرمز، ويختار ابنه، ويربط، ويعاين، ويفكّ الربط", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { id: "g1", name: "وليّ تجريبي", roles: ["GUARDIAN"], muddakirStaff: [], student: null } }));
  const sent: Record<string, unknown>[] = [];
  let tvs: object[] = [];
  await page.route("**/api/guardian/screen**", (r) => {
    if (r.request().method() === "POST") {
      const b = r.request().postDataJSON() as Record<string, unknown>;
      sent.push(b);
      tvs = b.action === "link" ? [{ id: "t1", label: "LG TV", name: "سعد أحمد المثال", linkedAt: "2026-12-30T15:00:00Z", lastSeenAt: "2026-12-30T15:05:00Z" }] : [];
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({ json: r.request().url().includes("child=") ? home : { children: [{ studentId: "k1", name: "سعد أحمد المثال" }, { studentId: "k2", name: "بدر أحمد المثال" }], tvs } });
  });

  await page.goto(`/guardian/screen#${PAIR}`);
  await expect(page.getByTestId("pair")).toBeVisible();
  expect(page.url()).not.toContain(PAIR); // لا يبقى الرمز في العنوان
  await expect(page.getByTestId("pair").getByRole("button").first()).toBeDisabled(); // حتى يختار الابن
  await page.getByRole("radio", { name: "سعد أحمد المثال" }).click();
  await page.getByRole("button", { name: "اربطه بشاشة سعد أحمد المثال" }).click();
  await expect(page.getByTestId("tv-row")).toBeVisible();
  expect(sent[0]).toEqual({ action: "link", studentId: "k1", pair: PAIR });
  await expect(page.getByTestId("pair")).toHaveCount(0);
  expect(await fits(page)).toBe(true);

  await page.getByRole("link", { name: "معاينة" }).click();
  await expect(page.getByTestId("tv").getByText("سعد أحمد المثال").first()).toBeVisible();
  await page.getByRole("button", { name: "رجوع" }).click();
  page.on("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "فكّ الربط" }).click();
  await expect(page.getByTestId("tv-row")).toHaveCount(0);
  expect(sent.at(-1)).toEqual({ action: "unlink", id: "t1" });
});

test("الأوائل كلّهم ظاهرون بلا قصّ، ولا صفر على الشاشة", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const top = Array.from({ length: 10 }, (_, i) => ({ rank: i + 1, name: `طالب ${i + 1}`, points: 500 - i * 11, isSon: false }));
  const son = { name: "سعد أحمد المثال", points: 0, rank: null, streak: 0, motivation: null, badges: [] };
  await page.route("**/api/tv", (r) => r.fulfill({ json: r.request().method() === "POST" ? { token: "tv-1", qr: DOT, pairUntil: "" } : { ...home, slides: [{ ...home.slides[0], son, top }] } }));
  await page.goto("/tv");
  const rows = page.getByTestId("home-row");
  await expect(rows).toHaveCount(10, { timeout: 15_000 });
  for (const row of await rows.all()) await expect(row).toBeInViewport({ ratio: 1 });
  expect((await page.getByTestId("tv").innerText()).match(/(?<!\d)0(?!\d)/)).toBeNull();
});
