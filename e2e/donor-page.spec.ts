/** E2E — المانح: «أثر عطائك» و«الاحتياجات» و«سوق البيدر»، على 360 وبثلاث لغات. أرقامٌ مجموعة بلا أسماء. كلّ الطلبات مُزوَّرة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });
const period = (from: string, k: number) => ({ from, to: "2026-12-28", parts: { hifz: 1240 * k, tarseekh: 3100 * k, review: 9860 * k, sard: 2720 * k }, pages: 16920 * k, ayahs: 174276 * k, letters: 9052200 * k, people: 206, attendance: 91, khatm: 4 });
const IMPACT = {
  periods: { week: { ...period("2026-12-22", 1), pages: null, ayahs: null, letters: null, parts: { hifz: null, tarseekh: null, review: null, sard: null }, khatm: null }, month: period("2026-12-10", 1), quarter: { ...period("2026-10-12", 2), parts: { hifz: 2480, tarseekh: null, review: 19720, sard: 5440 }, khatm: null }, year: period("2026-06-16", 5), all: period("2026-03-01", 6) },
  harvest: { date: "2026-12-23", makeup: false, juz: 136, faces: 2720, attended: 17, listeners: 68, excellent: 7, pass: 9 },
};
const NEEDS = { needs: [{ id: "n1", title: "مصحفاً", count: 30, description: "للطلاب الجدد" }, { id: "n2", title: "كرسياً", count: 12, description: null }] };

async function open(page: Page, path: string, { roles = ["DONOR"], locale = "ar", impact = 200 }: { roles?: string[]; locale?: string; impact?: number } = {}) {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, url: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000" }]);
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name: "مستخدم تجريبي", roles, muddakirStaff: [], student: null } }));
  await page.route("**/api/me/guarded", (r) => r.fulfill({ json: { students: [] } }));
  await page.route("**/api/market/bidder*", (r) => r.fulfill({ json: { items: [] } }));
  await page.route("**/api/needs", (r) => r.fulfill({ json: NEEDS }));
  await page.route("**/api/donor/impact", (r) => (impact === 200 ? r.fulfill({ json: IMPACT }) : r.fulfill({ status: impact, json: { error: "forbidden" } })));
  await page.goto(path);
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const [locale, title, harvest] of [["ar", "التقرير الشهري", "برنامج الحصاد"], ["en", "Monthly report", "Harvest Program"], ["ru", "Отчёт за месяц", "Программа «Жатва»"]] as const)
  test(`«أثر عطائك» (${locale}): الأرقام وأقسامها، ثمّ برنامج الحصاد`, async ({ page }) => {
    await open(page, "/admin/donor", { locale });
    const impact = page.getByTestId("impact");
    await expect(impact.getByRole("heading", { level: 3 })).toHaveText(title);
    for (const n of ["16,920", "174,276", "9,052,200", "1,240", "3,100", "9,860", "2,720", "206", "91%", "4"]) await expect(impact.getByText(n.replace(/,/g, locale === "ru" ? "\u00a0" : ","), { exact: true })).toBeVisible();
    const day = page.getByTestId("harvest");
    await expect(day.getByRole("heading", { level: 3 })).toHaveText(harvest);
    for (const n of ["136", "17", "68", "2,720", "7", "9", "8"]) await expect(day.getByText(n.replace(/,/g, locale === "ru" ? "\u00a0" : ","), { exact: true })).toBeVisible();
    expect(await fits(page)).toBe(true);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/donor-${locale}.png`, fullPage: true });
  });

test("المدد: كلٌّ بأرقامها، وما قلّ عن ثلاثة لا يظهر", async ({ page }) => {
  await open(page, "/admin/donor");
  await page.getByRole("button", { name: "ربعي" }).click();
  const impact = page.getByTestId("impact");
  await expect(impact.getByText("33,840", { exact: true })).toBeVisible();
  await expect(impact.getByText("ترسيخ")).toHaveCount(0);
  await expect(impact.getByText("ختم", { exact: false })).toHaveCount(0);
  await page.getByRole("button", { name: "أسبوعي" }).click();
  await expect(page.getByText("لا أرقام في هذه المدة بعد.")).toBeVisible();
  await expect(impact).toHaveCount(0);
  await page.getByRole("button", { name: "كامل الفترة" }).click();
  await expect(impact.getByText("101,520", { exact: true })).toBeVisible();
});

test("لكلّ قسمٍ زرّ مشاركةٍ يخرج صورته", async ({ page }) => {
  await page.addInitScript(() => {
    const shared: string[] = [];
    Object.assign(window, { shared });
    Object.assign(navigator, { canShare: () => true, share: (d: { files: File[] }) => { shared.push(...d.files.map((f) => `${f.type} ${f.name}`)); return Promise.resolve(); } });
  });
  await open(page, "/admin/donor");
  const canvases = page.getByTestId("share-canvas");
  for (const i of [0, 1]) await expect(canvases.nth(i)).toHaveAttribute("data-ready", "true", { timeout: 15_000 });
  const [impact, harvest] = await canvases.evaluateAll((l) => l.map((x) => (x as HTMLElement).dataset.text!));
  for (const x of ["16,920", "174,276", "حفظ جديد", "رواه الترمذي"]) expect(impact).toContain(x);
  expect(harvest).toContain("136");
  await page.getByRole("button", { name: "مشاركة · التقرير الشهري" }).click();
  await page.getByRole("button", { name: "مشاركة · برنامج الحصاد" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual(["image/png albarrak-impact-month-2026-12-28.png", "image/png albarrak-harvest-2026-12-23.png"]);
  if (process.env.SHOTS) for (const i of [0, 1]) {
    const url = await canvases.nth(i).evaluate((x) => (x as HTMLCanvasElement).toDataURL("image/jpeg", 0.8));
    (await import("node:fs")).writeFileSync(`${process.env.SHOTS}/share-${i}.jpg`, Buffer.from(url.split(",")[1]!, "base64"));
  }
});

test("التبويبات الثلاثة، والاحتياجات بلا مبالغ، و«تواصل مع الإدارة» يرسل رسالة", async ({ page }) => {
  await open(page, "/admin/donor");
  const tabs = page.getByTestId("donor-tabs");
  await expect(tabs.getByRole("link")).toHaveText(["أثر عطائك", "الاحتياجات", "سوق البيدر"]);
  await tabs.getByRole("link", { name: "الاحتياجات" }).click();
  const needs = page.getByTestId("needs");
  await expect(needs.getByRole("listitem")).toHaveCount(2);
  await expect(needs.getByRole("listitem").first()).toContainText("مصحفاً");
  await expect(needs).not.toContainText("ريال");
  expect(await fits(page)).toBe(true);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/donor-needs.png`, fullPage: true });
  let sent: unknown;
  await page.route("**/api/needs/contact", (r) => { sent = r.request().postDataJSON(); return r.fulfill({ json: { ok: true } }); });
  await needs.getByRole("button", { name: "تواصل مع الإدارة" }).click();
  await page.getByLabel("رسالتك").fill("أرغب في توفير المصاحف");
  await page.getByRole("button", { name: "إرسال" }).click();
  await expect(needs.getByRole("status")).toContainText("وصلت رسالتك");
  expect(sent).toEqual({ body: "أرغب في توفير المصاحف" });
  await page.getByTestId("donor-tabs").getByRole("link", { name: "سوق البيدر" }).click();
  await expect(page.getByTestId("open-baydar")).toBeVisible();
  await expect(page.getByTestId("donor-tabs").locator("[aria-current=page]")).toHaveText("سوق البيدر");
  expect(await fits(page)).toBe(true);
});

test("ما يطلبه المانح لا اسم فيه ولا معرّف، ومن يُمنع من الخادم لا يرى رقماً", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => { const p = new URL(r.url()).pathname; if (p.startsWith("/api/donor")) asked.push(p); });
  await open(page, "/admin/donor");
  await expect(page.getByTestId("impact")).toBeVisible();
  expect([...new Set(asked)]).toEqual(["/api/donor/impact"]); // لا قسم لطلاب كافل
  expect(JSON.stringify(IMPACT)).not.toMatch(/studentId|"name"/);
  await open(page, "/admin/donor", { roles: ["TEACHER"], impact: 403 });
  await expect(page.locator("main").getByRole("alert").filter({ hasText: "تعذّر التحميل" })).toBeVisible();
  await expect(page.getByTestId("impact")).toHaveCount(0);
});
