/** E2E — وليّ الأمر: أبناؤه في لوحةٍ واحدة، والاحتياجات؛ والمدير يضيفها ويغلقها ويقرأ الرسائل. على 360. كلّ الطلبات مُزوَّرة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });
const child = (studentId: string, name: string) => ({ studentId, name, programName: null, hafiz: false, attendance: { status: "PRESENT", noClass: false }, session: null, points: 5, nextStationLabel: null, todayPoints: 0, weekPoints: 0, khatmEstimate: null, hold: null });
const FAMILY = [
  { studentId: "k1", name: "سالم المثال", points: 240, places: [{ place: "حلقة العصر", rank: 12 }], faces: 14, attendance: 95 },
  { studentId: "k2", name: "عمر المثال", points: 410, places: [{ place: "مُدَّكِر", rank: 3 }], faces: 2, attendance: 100 },
  { studentId: "k3", name: "أنس المثال", points: 0, places: [{ place: "حلقة المغرب", rank: null }], faces: 0, attendance: null },
];
async function open(page: Page, path: string, roles: string[], locale = "ar") {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, url: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000" }]);
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name: "مستخدم تجريبي", roles, muddakirStaff: [], student: null } }));
  await page.route("**/api/needs", (r) => r.fulfill({ json: { needs: [{ id: "n1", title: "مصحفاً", count: 30, description: "للطلاب الجدد" }] } }));
  await page.route("**/api/guardian/family", (r) => r.fulfill({ json: { children: FAMILY } }));
  await page.route(/\/api\/guardian\/children(\?|$)/, (r) => r.fulfill({ json: { children: FAMILY.map((x) => child(x.studentId, x.name)), pendingEventsCount: 0, pendingMarketCount: 0 } }));
  await page.goto(path);
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const [locale, rank, cheer] of [["ar", "ترتيبه 12", "البداية بخطوة"], ["en", "Rank 12", "one step"], ["ru", "Место: 12", "первого шага"]] as const)
  test(`الأبناء كلّهم في لوحةٍ واحدة (${locale})`, async ({ page }) => {
    await open(page, "/guardian", ["GUARDIAN"], locale);
    const kids = page.getByTestId("family-child");
    await expect(kids).toHaveCount(3);
    for (const x of ["240", "14", "95%", rank]) await expect(kids.nth(0).getByText(x, { exact: true })).toBeVisible();
    await expect(kids.nth(2)).toContainText(cheer); // بلا نقاط: عبارةٌ لا ترتيب
    await expect(kids.nth(2)).not.toContainText("%");
    await expect(page.getByTestId("baydar-door")).toHaveAttribute("href", "/bidder");
    await expect(page.locator('a[href="/bidder/new"]')).toBeVisible();
    await expect(page.getByTestId("needs").getByRole("listitem")).toHaveCount(1);
    await expect(page.getByTestId("child-tabs").getByRole("button")).toHaveCount(3); // وتفاصيل كلّ ابنٍ كما كانت
    expect(await fits(page)).toBe(true);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/family-${locale}.png`, fullPage: true });
  });

test("المدير: يضيف احتياجاً ويغلقه، ويقرأ رسالةً ويعلّمها", async ({ page }) => {
  const sent: unknown[] = [];
  let closedAt: string | null = null;
  await open(page, "/", ["SUPER_ADMIN"]);
  await page.route("**/api/admin/needs", (r) => {
    if (r.request().method() !== "GET") { const b = r.request().postDataJSON() as { closed?: boolean }; sent.push(b); if (b.closed) closedAt = "2026-12-28T10:00:00Z"; return r.fulfill({ json: { ok: true, id: "n2" } }); }
    return r.fulfill({ json: { needs: [{ id: "n1", title: "مصحفاً", count: 30, description: "للطلاب الجدد", createdAt: "2026-12-27T10:00:00Z", closedAt }], messages: [{ id: "m1", name: "مانح تجريبي", phone: "966500000000", roles: ["DONOR"], body: "أرغب في توفير المصاحف", createdAt: "2026-12-28T09:00:00Z", handledAt: null }] } });
  });
  await page.goto("/admin/needs");
  await expect(page.getByText("أرغب في توفير المصاحف")).toBeVisible();
  expect(await fits(page)).toBe(true);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/admin-needs.png`, fullPage: true });
  const box = page.getByTestId("need-form");
  await box.getByLabel("الشيء").fill("كرسياً"); await box.getByLabel("العدد").fill("12"); await box.getByLabel("الوصف").fill("للمصلى");
  await box.getByRole("button", { name: "حفظ" }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ title: "كرسياً", count: 12, description: "للمصلى" });
  await page.getByRole("button", { name: "إغلاق", exact: true }).click();
  await expect(page.getByRole("button", { name: "إعادة فتح" })).toBeVisible();
  await page.getByRole("button", { name: "تم التواصل" }).click();
  await expect.poll(() => sent.length).toBe(3);
});
