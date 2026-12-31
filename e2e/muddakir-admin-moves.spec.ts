/** إداريّ مُدَّكِر: ينقل الحافظ مباشرةً ولو إلى نفسه، ويتابع حفّاظه، ويُشعَر المدير. بيانات وهميّة. */
import { test, expect, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const ADMIN = "إداري تجريبي", A = "مشرف تجريبي أ";
async function open(page: Page, url: string, me: object, locale = "ar") {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: ADMIN, userId: "ad", roles: [], ...me } }));
  await page.goto(url);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : null);
const HAFIZ = { studentId: "h1", name: "حافظ تجريبي", stage: 1, phase: "MEMORIZE", deliveryMode: "HUDURI", track: 1, supervisorId: "sa", supervisorName: A, memorized: 20, mode: "ACTIVE", tilawaEnabled: false, paused: null, pendingTrack: null };

for (const [locale, moved, free] of [["ar", "عُيِّن المشرف", "إداري، عنده 2"], ["en", "", "Administrator, has 2"], ["ru", "", "Администратор, у него 2"]]) {
  test(`الإداريّ (${locale}): زرّ النقل وحده، وينقل إلى نفسه بلا حدّ`, async ({ page }) => {
    const sent: unknown[] = [];
    await page.route("**/api/muddakir", (r) => {
      if (r.request().method() === "POST") { sent.push(r.request().postDataJSON()); return r.fulfill({ status: 201, json: { executed: true } }); }
      return r.fulfill({ json: { canManage: false, canMove: true, hafiz: [HAFIZ], tracks: [1, 2, 3], supervisors: [
        { id: "sa", name: A, load: 4, max: 4, full: true }, { id: "sb", name: "مشرف تجريبي ب", load: 4, max: 4, full: true }, { id: "ad", name: ADMIN, load: 2, max: 0, full: false, admin: true },
      ] } });
    });
    await open(page, "/admin/muddakir", { muddakirStaff: ["ADMIN"] }, locale);
    await page.locator("[aria-expanded=false]").filter({ hasText: HAFIZ.name }).click();
    const card = page.locator("li").filter({ hasText: HAFIZ.name });
    await expect(card.getByRole("button")).toHaveCount(2); // البطاقة نفسها، والنقل
    await card.getByRole("button").last().click();
    const pick = page.getByRole("dialog").getByRole("button").filter({ hasText: ADMIN });
    await expect(pick).toContainText(free);
    await expect(page.getByRole("dialog").getByRole("button").filter({ hasText: "مشرف تجريبي ب" })).toBeDisabled();
    expect(await overflow(page)).toBe(0);
    await shot(page, `move-${locale}`);
    await pick.click();
    await expect.poll(() => sent).toEqual([{ action: "assign", studentId: "h1", supervisorId: "ad" }]);
    if (moved) await expect(page.getByText(moved).first()).toBeVisible();
  });
}

for (const [locale, text] of [["ar", `نقل ${ADMIN} الحافظ حافظ تجريبي من ${A} إلى ${ADMIN}.`], ["en", " to "], ["ru", "теперь"]])
  test(`مدير مُدَّكِر (${locale}): يصله إشعار النقل والإنابة`, async ({ page }) => {
    const base = { studentId: null, name: null, by: ADMIN, from: A, to: null, track: null, reason: null };
    await page.route("**/api/muddakir/notices**", (r) => r.fulfill({ json: { notices: [
      { ...base, id: "n1", kind: "HAFIZ_MOVED", studentId: "h1", name: "حافظ تجريبي", to: ADMIN }, { ...base, id: "n2", kind: "DEPUTY_SET", day: "2099-01-04", until: "2099-01-04", count: 3 }, { ...base, id: "n3", kind: "DEPUTY_ENDED", count: 3 },
    ] } }));
    await page.route("**/api/muddakir/deputies**", (r) => r.fulfill({ json: { rows: [], supervisors: [] } }));
    await open(page, "/admin/muddakir/deputies", { name: "مدير تجريبي", userId: "m", muddakirStaff: ["MANAGER"] }, locale);
    const notices = page.getByTestId("muddakir-notice");
    await expect(notices).toHaveCount(3);
    await expect(notices.first()).toContainText(text);
    await expect(notices.nth(1)).toContainText("3");
    expect(await overflow(page)).toBe(0);
    await shot(page, `notices-${locale}`);
  });
