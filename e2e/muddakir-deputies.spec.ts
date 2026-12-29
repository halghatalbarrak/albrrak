/** الإنابة المؤقّتة لمشرفي مُدَّكِر: صفحة المدير، والإشعار، وصفحة النائب وحضور اللقاء. بيانات وهميّة. */
import { test, expect, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const A = "مشرف تجريبي أ", B = "مشرف تجريبي ب", C = "مشرف تجريبي ج";
const ROW = { id: "b1", absentName: A, from: "2099-01-04", to: "2099-01-10", createdByName: "مدير تجريبي", deputies: [
  { id: "sb", name: B, hafiz: ["حافظ تجريبي 1"], state: "active" }, { id: "sc", name: C, hafiz: ["حافظ تجريبي 2", "حافظ تجريبي 3"], state: "active" },
] };

async function open(page: Page, url: string, me: object, locale = "ar") {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: B, userId: "sb", roles: [], muddakirStaff: ["SUPERVISOR"], ...me } }));
  await page.goto(url);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }) : null);

for (const [locale, active, ended] of [["ar", "سارية", "أُنهيت مبكراً"], ["en", "Active", "Ended early"], ["ru", "Действует", "Завершена досрочно"]]) {
  test(`المدير (${locale}): يوزّع الحفّاظ على نائبين، ثمّ يُنهي أحدهما بتأكيد`, async ({ page }) => {
    let rows: (typeof ROW)[] = [], sent: unknown, removed: unknown;
    await page.route("**/api/muddakir/deputies**", (r) => {
      const m = r.request().method();
      if (m === "POST") { sent = r.request().postDataJSON(); rows = [ROW]; }
      if (m === "DELETE") { removed = r.request().postDataJSON(); rows = [{ ...ROW, deputies: [{ ...ROW.deputies[0], state: "cancelled" }, ROW.deputies[1]] }]; }
      return r.fulfill({ json: m === "GET" ? { rows, supervisors: [
        { id: "sa", name: A, hafiz: [1, 2, 3].map((i) => ({ studentId: `h${i}`, name: `حافظ تجريبي ${i}` })) }, { id: "sb", name: B, hafiz: [] }, { id: "sc", name: C, hafiz: [] },
      ] } : { id: "b1" } });
    });
    await open(page, "/admin/muddakir/deputies", { roles: ["CIRCLE_MANAGER"], muddakirStaff: [] }, locale);
    const form = page.getByTestId("deputy-form"), selects = form.locator("select");
    await expect(selects.first().locator("option")).toHaveCount(2, { timeout: 10_000 }); // من عنده حفّاظ وحده
    await selects.first().selectOption("sa");
    await form.locator("input[type=date]").nth(0).fill("2099-01-04");
    await form.locator("input[type=date]").nth(1).fill("2099-01-10");
    await expect(form.locator("button[type=submit]")).toBeDisabled();
    await selects.nth(1).selectOption("sc"); // واحدٌ للجميع
    await selects.nth(2).selectOption("sb"); // إلّا الأوّل
    await expect(selects.nth(1)).toHaveValue("");
    await shot(page, `form-${locale}`);
    await form.locator("button[type=submit]").click();
    const row = page.getByTestId("deputy-row");
    await expect(row).toContainText(active);
    expect(sent).toEqual({ absentId: "sa", startsOn: "2099-01-04", endsOn: "2099-01-10", items: [{ studentId: "h1", deputyId: "sb" }, { studentId: "h2", deputyId: "sc" }, { studentId: "h3", deputyId: "sc" }] });
    expect(await overflow(page)).toBe(0);
    await shot(page, `list-${locale}`);
    await row.getByRole("button").first().click();
    expect(removed).toBeUndefined(); // الأولى تطلب التأكيد فقط
    await row.getByRole("button").first().click();
    await expect(row).toContainText(ended);
    expect(removed).toEqual({ id: "b1", deputyId: "sb" });
    await expect(row.getByRole("button")).toHaveCount(1);
  });
}

const IND = { stage: 1, track: 1, shortfallDays: 0, makeupPending: 0, excusesThisMonth: 0, excuseLimit: null, excuseLimitExceeded: false, repErrors: 0, weakFaces: 0, openTreatments: 0, trackRequestPending: false };
const DEP = { name: A, until: "2099-01-10" };
const DETAIL = {
  studentId: "h1", name: "حافظ تجريبي 1", track: 1, pendingTrack: null, effectiveFrom: null, reviewCycleDays: 7, tracks: [1, 2, 3],
  week: { weekStart: "2098-12-31", weekEnd: "2099-01-06", meetingDay: "WEDNESDAY", confirmed: true, heardCount: 1 },
  facesToHear: [{ page: 5, weak: false }], heardThisWeek: [], openTreatments: [], trackRequest: { track: 2 },
  stageProgress: { stage: 1, memorized: 5, total: 100, ready: false, mode: "ACTIVE", awaitingFinal: false, graduated: false }, tathbit: null, indicators: IND, attendance: "PRESENT",
  log: [{ act: "PRESENT", page: null, line: null, n: null, by: B, deputy: true, at: "2099-01-06T17:00:00.000Z" }, { act: "ERROR", page: 5, line: 3, n: null, by: A, deputy: false, at: "2099-01-05T17:00:00.000Z" }],
};

test("النائب: إشعارٌ، وحفّاظٌ بالإنابة، وحضورٌ يُسجَّل ويُلغى، وليس له ما للمشرف الأصليّ", async ({ page }) => {
  const acts: Record<string, unknown>[] = [], seen: unknown[] = [];
  let attendance = "NONE", deputy: typeof DEP | null = DEP;
  await page.route("**/api/muddakir/deputies**", (r) => {
    if (r.request().method() === "PATCH") { seen.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true } }); }
    return r.fulfill({ json: { notices: [{ id: "b1", side: "deputy", cancelled: false, from: "2099-01-04", to: "2099-01-10", absentName: A, deputyName: B, hafiz: ["حافظ تجريبي 1"] }] } });
  });
  await page.route("**/api/muddakir/supervisor**", (r) => {
    if (r.request().method() === "POST") { const b = r.request().postDataJSON() as { status: string }; acts.push(b); attendance = b.status; return r.fulfill({ json: {} }); }
    return r.fulfill({ json: r.request().url().includes("studentId") ? { ...DETAIL, attendance, deputy } : { canManageAll: false, meetingOn: "2099-01-06", hafiz: [{ ...IND, studentId: "h1", name: "حافظ تجريبي 1", attendance, deputy }] } });
  });
  await open(page, "/muddakir/supervisor", {});
  const notice = page.getByTestId("deputy-notice");
  await expect(notice).toContainText(`تنوب عن ${A}`, { timeout: 10_000 });
  await expect(page.getByText(`بالإنابة عن ${A}`)).toBeVisible();
  await shot(page, "deputy-list");
  await notice.getByRole("button", { name: "علمت" }).click();
  await expect(notice).toHaveCount(0);
  expect(seen).toEqual([{ id: "b1" }]);
  const absent = page.getByRole("button", { name: "غائب: حافظ تجريبي 1" });
  await absent.click();
  await expect(absent).toHaveAttribute("aria-pressed", "true");
  await absent.click();
  await expect(absent).toHaveAttribute("aria-pressed", "false");
  expect(acts.map((a) => [a.action, a.status])).toEqual([["attend", "ABSENT"], ["attend", "NONE"]]);
  await page.getByRole("button", { name: "فتح", exact: true }).first().click();
  await page.getByText("من قام بكل عمل").click();
  await expect(page.getByTestId("meeting-log")).toContainText(`${B} (نائباً)`);
  await expect(page.getByTestId("meeting-log")).toContainText("سجّل خطأ في الوجه 5، السطر 3");
  expect(await overflow(page)).toBe(0);
  await shot(page, "deputy-detail");
  const cycle = page.getByLabel("دورة المراجعة", { exact: false }), track = page.getByText("طلبٌ من الحافظ");
  await expect(cycle).toHaveCount(0);
  await expect(track).toHaveCount(0);
  deputy = null; // المشرف الأصليّ يراها
  await page.reload();
  await page.getByRole("button", { name: "فتح", exact: true }).first().click();
  await expect(cycle.first()).toBeVisible();
});

test("الحافظ: إشعارٌ بمن ينوب عن مشرفه", async ({ page }) => {
  await page.route("**/api/muddakir/deputies**", (r) => r.fulfill({ json: { notices: [{ id: "b1", side: "hafiz", cancelled: false, from: "2099-01-04", to: "2099-01-10", absentName: A, deputyName: B, hafiz: [] }] } }));
  await page.route("**/api/muddakir/today**", (r) => r.fulfill({ status: 403, json: { key: "hafizSuspended" } }));
  await open(page, "/muddakir", { roles: ["STUDENT"], muddakirStaff: [], isMuddakirHafiz: true });
  await expect(page.getByTestId("deputy-notice")).toContainText(`ينوب ${B} عن مشرفك ${A}`, { timeout: 10_000 });
});
