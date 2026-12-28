/** «كشف نقاطي» للحافظ والطالب ووليّ الأمر، وضبط القيم عند الإدارة. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";
import { DEFAULT_POINTS } from "../src/lib/points";

test.use({ serviceWorkers: "block", viewport: { width: 360, height: 780 } });
const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const row = (id: string, day: string, rule: string | null, code: string, amount: number, more: object = {}) =>
  ({ id, day, rule, item: null, amount, state: amount ? "MOVED" : "NONE", code, facts: {}, text: null, by: null, cancelled: false, ...more });
const HAFIZ = {
  name: "حافظ تجريبي", balance: 742, earned: 948, deducted: 106, spent: 100, before: "2026-12-20", streak: { now: 4, goal: 7 },
  earn: { groups: ["daily", "quran"], values: DEFAULT_POINTS, items: [], listener: true },
  days: [
    { day: "2026-12-25", rows: [
      row("1", "2026-12-25", "WARD", "WARD_DONE", 5, { state: "PENDING" }), row("2", "2026-12-25", "REVIEW", "REVIEW_MISSED", -5, { state: "PENDING", facts: { full: 5 } }),
      row("3", "2026-12-25", "QURAN_DAY", "QURAN_DAY_PASS", 100, { facts: { juz: 10, errors: 25, excellentMax: 20, passMax: 100, min: 1, excellent: 500 } }),
      row("4", "2026-12-25", "LISTENER", "LISTENER_HEARD", 5),
    ] },
    { day: "2026-12-22", rows: [
      row("5", "2026-12-22", "WARD", "WARD_HALF", 3, { facts: { full: 5 } }), row("6", "2026-12-22", "QURAN_ABSENT", "QURAN_ABSENT_ABSENT", -40, { facts: { asked: 100 } }),
      row("7", "2026-12-22", "BAYDAR", "BOUGHT", -100, { text: "كرة قدم" }), row("8", "2026-12-22", null, "UNKNOWN", 5, { item: "بند قديم" }),
      row("9", "2026-12-22", "WARD", "WARD_DONE", 5, { cancelled: true }),
    ] },
  ],
};
const PUPIL = {
  ...HAFIZ, name: "ابن تجريبي", balance: 260, earned: 270, deducted: 10, spent: 0, streak: null, before: null,
  earn: { groups: ["hasad"], values: DEFAULT_POINTS, items: [{ name: "نظافة المكان", value: 3 }], listener: false },
  days: [{ day: "2026-12-24", rows: [
    row("1", "2026-12-24", "HASAD", "HASAD_WAITING", 0, { state: "PENDING", facts: { label: "الأصلية الأولى" } }),
    row("2", "2026-12-24", "HASAD", "HASAD_HIZB_EXCELLENT", 200, { facts: { label: "ح60" } }), row("3", "2026-12-24", null, "EV_ATTENDANCE_PRESENT", 5, { item: "الحضور" }),
    row("4", "2026-12-24", null, "GIVEN_BY", 65, { item: "مبادرة", by: "معلّم تجريبي", text: "ساعد زميله" }),
  ] }],
};
async function open(page: Page, path: string, me: object, routes: Record<string, object>, locale = "ar") {
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", roles: ["STUDENT"], muddakirStaff: [], ...me } }));
  for (const [url, json] of Object.entries(routes)) await page.route(url, (r) => r.fulfill({ json }));
  await page.goto(path);
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }); };
const at = (page: Page, code: string) => page.locator(`[data-code="${code}"]`);

test("الحافظ: رصيده ومداومته، وكلّ حركةٍ بسببها، وما لم يأخذه", async ({ page }) => {
  await open(page, "/me/points", { isMuddakirHafiz: true }, { "**/api/me/points": HAFIZ });
  await expect(page.getByTestId("points-balance")).toHaveText("742");
  for (const [k, v] of [["earned", "948"], ["deducted", "106"], ["spent", "100"]]) await expect(page.getByTestId(`points-${k}`)).toContainText(v!);
  await expect(page.getByTestId("points-streak")).toContainText("المداومة: 4 من 7");
  await expect(at(page, "REVIEW_MISSED")).toContainText("لم تأخذ 5: لم تكتمل المراجعة.");
  await expect(at(page, "REVIEW_MISSED")).toContainText("بانتظار تأكيد المشرف");
  await expect(at(page, "WARD_HALF")).toContainText("نصف الدرجة: أول يوم بعد انقطاع");
  await expect(at(page, "QURAN_DAY_PASS")).toContainText("لا مكافأة مميز (500): أخطاؤك 25 والحد 20.");
  await expect(at(page, "QURAN_ABSENT_ABSENT")).toContainText("كان الخصم 100، ورصيدك لا ينزل تحت 0.");
  await expect(at(page, "UNKNOWN")).toContainText("غير مسجل");
  await expect(at(page, "BOUGHT")).toContainText("كرة قدم");
  await fits(page);
  await shot(page, "hafiz");
  await page.getByRole("button", { name: /كيف أكسب/ }).click();
  await expect(page.getByTestId("points-how")).toContainText("خطآن فأقل في الجزء");
  await expect(page.getByTestId("points-how")).toContainText("برنامج الحصاد: غير متقنأكثر من 10 أخطاء في الجزء0");
  await expect(page.getByTestId("points-how")).not.toContainText("حصاد الحزب");
  await fits(page);
  await shot(page, "hafiz-how");
});

test("«عرض الأقدم» يضيف الأيّام الأقدم", async ({ page }) => {
  await open(page, "/me/points", {}, { "**/api/me/points": HAFIZ, "**/api/me/points?before=2026-12-20": { ...HAFIZ, before: null, days: [{ day: "2026-12-19", rows: [row("z", "2026-12-19", "WARD", "WARD_DONE", 5)] }] } });
  await expect(page.getByTestId("points-day")).toHaveCount(2);
  await page.getByRole("button", { name: "عرض الأقدم" }).click();
  await expect(page.getByTestId("points-day")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "عرض الأقدم" })).toHaveCount(0);
});

test("وليّ الأمر: كشف ابنه الطالب، ولا يُطلب كشف ابنه الحافظ", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/api/me/points")) asked.push(new URL(r.url()).search); });
  await open(page, "/guardian/points?child=s2", { roles: ["GUARDIAN"] }, {
    "**/api/me/guarded": { students: [{ studentId: "s1", name: "ابن تجريبي", hafiz: false }, { studentId: "s2", name: "ابن حافظ", hafiz: true }] }, "**/api/me/points?child=*": PUPIL,
  });
  await expect(page.getByTestId("points-balance")).toHaveText("260");
  await expect(at(page, "HASAD_WAITING")).toContainText("بانتظار اعتماد الإدارة");
  await expect(at(page, "GIVEN_BY")).toContainText("من معلّم تجريبي: ساعد زميله");
  await expect(page.getByText("كشف الحافظ في مُدَّكِر يراه هو وحده.")).toBeVisible();
  expect(new Set(asked)).toEqual(new Set(["?child=s1"]));
  await fits(page);
  await page.getByRole("button", { name: /كيف أكسب/ }).click();
  await expect(page.getByTestId("points-how")).toContainText("نظافة المكان");
  await shot(page, "guardian");
});

for (const locale of ["en", "ru"]) test(`لا عربيّة في الكشف (${locale})`, async ({ page }) => {
  await open(page, "/me/points", { name: "Demo" }, { "**/api/me/points": { ...HAFIZ, days: HAFIZ.days.map((d) => ({ ...d, rows: d.rows.map((r) => ({ ...r, item: r.item && "Old", text: r.text && "Ball" })) })) } }, locale);
  await page.getByTestId("points-how").getByRole("button").click();
  await expect(page.getByTestId("points-row")).toHaveCount(9);
  expect(await page.getByTestId("points-statement").innerText()).not.toMatch(/[\u0621-\u064A]/);
  await fits(page);
  await shot(page, locale);
});

test("الإدارة تضبط القيم، ويُرسل ما تغيّر وحده", async ({ page }) => {
  await open(page, "/admin/economy", { roles: ["CIRCLE_MANAGER"] }, { "**/api/admin/economy": { items: [] } });
  let sent: unknown = null;
  await page.route("**/api/points/values", (r) => { if (r.request().method() === "PUT") sent = r.request().postDataJSON(); return r.fulfill({ json: { groups: ["daily", "quran", "hasad"], values: DEFAULT_POINTS } }); });
  await page.reload();
  const box = page.getByTestId("points-values");
  await expect(box.getByRole("spinbutton")).toHaveCount(18);
  await box.getByLabel("مكافأة المداومة").fill("30");
  await shot(page, "values");
  await fits(page);
  await box.getByRole("button", { name: "حفظ" }).click();
  await expect(box.getByRole("status")).toHaveText("حُفظت.");
  expect(sent).toEqual({ streakBonus: 30 });
});
