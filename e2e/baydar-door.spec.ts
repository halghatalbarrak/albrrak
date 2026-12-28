/** E2E — زرّ «سوق البيدر» في رئيسيّة كلّ دور، ورقم التواصل في الإعدادات، على 360. كلّ الطلبات مُزوَّرة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });

async function open(page: Page, path: string, me: object, locale = "ar") {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, url: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000" }]);
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name: "مستخدم تجريبي", roles: [], muddakirStaff: [], student: null, ...me } }));
  // ما تتوقّف عليه الصفحة قبل إطارها.
  await page.route("**/api/muddakir/recitation", (r) => r.fulfill({ json: { candidates: [] } }));
  await page.route("**/api/muddakir/today", (r) => r.fulfill({ status: 403, json: { key: "hafizSuspended", error: "x" } }));
  await page.route(/\/api\/guardian\/children(\?|$)/, (r) => r.fulfill({ json: { children: [{ studentId: "k1", name: "ابن تجريبي", programName: null, hafiz: false, attendance: { status: null, noClass: true }, session: null, points: 0, nextStationLabel: null, todayPoints: 0, weekPoints: 0, khatmEstimate: null, hold: null }] } }));
  await page.goto(path);
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

const HOMES: [string, string, object][] = [
  ["الإدارة", "/admin", { roles: ["SUPER_ADMIN"] }],
  ["المعلّم", "/admin/unified", { roles: ["TEACHER"], teacherHasCircles: true }],
  ["مدير مُدَّكِر", "/admin/muddakir/overview", { muddakirStaff: ["MANAGER"] }],
  ["المختبِر", "/muddakir/recitation", { muddakirStaff: ["EXAMINER"] }],
  ["المسمِّع", "/listener", { isListener: true }],
  ["وليّ الأمر", "/guardian", { roles: ["GUARDIAN"] }],
  ["الطالب", "/me", { roles: ["STUDENT"], student: { id: "s1" } }],
  ["الحافظ", "/muddakir", { roles: ["STUDENT"], isMuddakirHafiz: true, student: { id: "s1" } }],
];
for (const [who, path, me] of HOMES)
  test(`${who}: «سوق البيدر» ظاهرٌ في رئيسيّته`, async ({ page }) => {
    await open(page, path, me);
    const door = page.getByTestId("baydar-door");
    await expect(door).toContainText("سوق البيدر");
    await expect(door).toHaveAttribute("href", "/bidder");
    expect((await door.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await fits(page)).toBe(true);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/door${path.replaceAll("/", "-")}.png` });
  });

test("لا يظهر في غير الرئيسيّة", async ({ page }) => {
  await open(page, "/admin/contact", { roles: ["SUPER_ADMIN"] });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("baydar-door")).toHaveCount(0);
});

test("رقم التواصل: يُحفظ، ويُمسح، ويُقال الخطأ", async ({ page }) => {
  const sent: unknown[] = [];
  let phone: string | null = null;
  await open(page, "/admin", { roles: ["SUPER_ADMIN"] });
  await page.route("**/api/admin/contact", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: { phone } });
    const body = r.request().postDataJSON() as { phone: string };
    sent.push(body);
    if (body.phone === "12") return r.fulfill({ status: 400, json: { error: "رقم الجوال غير صحيح." } });
    phone = body.phone ? "966500000000" : null;
    return r.fulfill({ json: { phone } });
  });
  await page.goto("/admin/contact");
  const input = page.getByLabel("الجوال"), save = page.getByRole("button", { name: "حفظ" });
  await input.fill("12"); await save.click();
  await expect(page.locator("form").getByRole("alert")).toHaveText("رقم الجوال غير صحيح.");
  await input.fill("0500000000"); await save.click();
  await expect(page.getByRole("status")).toHaveText("حُفظ الرقم.");
  await expect(input).toHaveValue("050 000 0000");
  expect(await fits(page)).toBe(true);
  await input.fill(""); await save.click();
  await expect.poll(() => sent).toEqual([{ phone: "12" }, { phone: "0500000000" }, { phone: "" }]);
});
