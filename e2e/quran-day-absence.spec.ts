/** «اليوم القرآنيّ»: الاعتذار والإيقاف عند الإدارة والحافظ ووليّه. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
async function setup(page: Page, me: object, locale = "ar") {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", roles: [], muddakirStaff: [], ...me } }));
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

const VIEW = (admin: boolean) => ({
  admin,
  apologies: [{ id: "a1", name: "حافظ تجريبي ثالث", status: "PENDING", byGuardian: true, at: "2026-12-24T08:00:00.000Z", reason: admin ? "سفرٌ مع الأهل" : null }],
  suspended: [
    { id: "s1", name: "حافظ تجريبي أول", at: "2026-12-25T15:00:00.000Z", hasExcuse: true, byGuardian: false, excuse: admin ? "كنت مريضاً ذلك اليوم" : null, apology: null },
    { id: "s2", name: "حافظ تجريبي ثانٍ", at: "2026-12-25T15:00:00.000Z", hasExcuse: false, byGuardian: false, excuse: null, apology: admin ? "عندي اختبار" : null },
  ],
  owed: [{ id: "s3", name: "حافظ تجريبي رابع", makeupDate: "2027-01-01" }],
  decided: [{ id: "s4", name: "حافظ تجريبي خامس", decision: "EXPELLED", at: "2026-12-20T15:00:00.000Z", makeupDate: null, reason: "غيابٌ متكرّر" }],
});
async function admin(page: Page, isAdmin: boolean, locale = "ar") {
  await setup(page, isAdmin ? { roles: ["SUPER_ADMIN"] } : { muddakirStaff: ["MANAGER"] }, locale);
  const sent: unknown[] = [];
  await page.route("**/api/muddakir/quran-day/absence", (r) => {
    if (r.request().method() === "POST") { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true } }); }
    return r.fulfill({ json: VIEW(isAdmin) });
  });
  await page.goto("/admin/muddakir/absence");
  return sent;
}

test("إدارة المنصّة تقرأ العذر، وتعيد بموعد، وتفصل بسبب، وتقبل الاعتذار", async ({ page }) => {
  const sent = await admin(page, true);
  const first = page.getByTestId("suspended").first();
  await expect(first).toContainText("كنت مريضاً ذلك اليوم");
  await expect(page.getByTestId("suspended").nth(1)).toContainText("اعتذاره قبل اليوم: عندي اختبار");
  await fits(page);
  await first.getByRole("button", { name: "إعادته" }).click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByRole("button", { name: "إعادته" })).toBeDisabled();
  await modal.getByLabel("موعد اليوم التعويضيّ").fill("2099-01-02");
  await modal.getByRole("button", { name: "إعادته" }).click();
  await expect(modal).toHaveCount(0);
  await first.getByRole("button", { name: "فصله" }).click();
  await modal.getByLabel("السبب").fill("غيابٌ متكرّر");
  await modal.getByRole("button", { name: "فصله" }).click();
  await expect(modal).toHaveCount(0);
  await page.getByTestId("apology").getByRole("button", { name: "قبول" }).click();
  await expect.poll(() => sent).toEqual([{ action: "restore", id: "s1", date: "2099-01-02" }, { action: "expel", id: "s1", reason: "غيابٌ متكرّر" }, { action: "accept", id: "a1" }]);
});

test("مدير البرنامج يطّلع بلا نصوصٍ ولا أزرار قرار", async ({ page }) => {
  await admin(page, false);
  await expect(page.getByText("للاطّلاع فقط.", { exact: false })).toBeVisible();
  await expect(page.getByTestId("suspended").first()).toContainText("كتب عذره");
  await expect(page.getByTestId("suspended").nth(1)).toContainText("لم يكتب عذره");
  await expect(page.getByTestId("apology")).toContainText("ينتظر");
  for (const name of ["إعادته", "فصله", "قبول", "رفض"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  await fits(page);
});

const MINE = { studentId: "h1", name: "حافظ تجريبي أول", self: true, suspension: null as object | null, apology: null as object | null, canApologise: false, makeupDate: null as string | null };
/** خادمٌ وهميّ: يغيّر حال الحافظ بما يُرسَل. */
async function mine(page: Page, start: Partial<typeof MINE>) {
  let current = { ...MINE, ...start };
  const sent: unknown[] = [];
  await page.route("**/api/muddakir/quran-day/mine", (r) => {
    if (r.request().method() === "POST") {
      const body = r.request().postDataJSON() as { action: string };
      sent.push(body);
      current = body.action === "excuse" ? { ...current, suspension: { excuseSent: true, canWrite: false } } : { ...current, apology: { status: "PENDING" }, canApologise: false };
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({ json: [current] });
  });
  return sent;
}
async function hafiz(page: Page, locale = "ar") {
  await setup(page, { isMuddakirHafiz: true }, locale);
  await page.route("**/api/muddakir/today", (r) => r.fulfill({ status: 403, json: { key: "hafizSuspended" } }));
  const sent = await mine(page, { suspension: { excuseSent: false, canWrite: true } });
  await page.goto("/muddakir");
  return sent;
}

test("الموقوف يرى رسالته، ويكتب عذره ويرسله مرّة", async ({ page }) => {
  const sent = await hafiz(page);
  const box = page.getByTestId("quran-day-suspended");
  await expect(box.getByRole("heading")).toHaveText("تم إيقافك لأنك لم تحضر اليوم القرآني");
  await expect(box.getByRole("button", { name: "إرسال" })).toBeDisabled();
  await box.getByLabel("اكتب عذرك").fill("كنت مريضاً");
  await fits(page);
  await box.getByRole("button", { name: "إرسال" }).click();
  await expect(box.getByRole("status")).toHaveText("وصل العذر إلى الإدارة، وتنتظر قرارها.");
  await expect(box.getByRole("textbox")).toHaveCount(0);
  expect(sent).toEqual([{ action: "excuse", studentId: "h1", text: "كنت مريضاً" }]);
});

async function guardian(page: Page, start: Partial<typeof MINE>) {
  await setup(page, { roles: ["GUARDIAN"] });
  await page.route("**/api/guardian/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/guardian/children", (r) => r.fulfill({ json: { pendingEventsCount: 0, pendingMarketCount: 0, children: [{
    studentId: "h1", name: "حافظ تجريبي أول", programName: "المُدَّكِر", attendance: { status: null, noClass: false }, session: null, points: 0, nextStationLabel: null, todayPoints: 0, weekPoints: 0, khatmEstimate: null,
  }] } }));
  const sent = await mine(page, { self: false, ...start });
  await page.goto("/guardian");
  return sent;
}

test("وليّ الأمر يعتذر قبل اليوم", async ({ page }) => {
  const sent = await guardian(page, { canApologise: true, makeupDate: "2027-01-01" });
  const box = page.getByTestId("quran-day-mine");
  await expect(box).toContainText("موعد اليوم القرآنيّ التعويضيّ");
  await box.getByRole("button", { name: "الاعتذار عن اليوم القرآنيّ القادم" }).click();
  await box.getByLabel("سبب الاعتذار").fill("سفر");
  await fits(page);
  await press(page, "إرسال");
  await expect(box.getByRole("status")).toHaveText("الاعتذار عن اليوم القرآنيّ: ينتظر");
  expect(sent).toEqual([{ action: "apologise", studentId: "h1", text: "سفر" }]);
});

test("وليّ الأمر يكتب عذر من لا حساب له وحده", async ({ page }) => {
  await guardian(page, { suspension: { excuseSent: false, canWrite: true } });
  const box = page.getByTestId("quran-day-suspended");
  await expect(box.getByRole("heading")).toHaveText("أُوقف حافظ تجريبي أول لأنّه لم يحضر اليوم القرآنيّ");
  await expect(box.getByLabel("اكتب عذره")).toBeVisible();
  await page.unroute("**/api/muddakir/quran-day/mine");
  await mine(page, { self: false, suspension: { excuseSent: false, canWrite: false } });
  await page.reload();
  await expect(box).toContainText("يكتب عذره من حسابه.");
  await expect(box.getByRole("textbox")).toHaveCount(0);
});

for (const locale of ["en", "ru"]) {
  test(`شاشة الإدارة بلغة ${locale} على ٣٦٠`, async ({ page }) => {
    await admin(page, false, locale);
    await expect(page.getByTestId("suspended")).toHaveCount(2);
    await fits(page);
    expect((await page.getByTestId("suspended").first().innerText()).replace("حافظ تجريبي أول", "")).not.toMatch(/[\u0600-\u06FF]/);
  });
  test(`شاشة الموقوف بلغة ${locale} على ٣٦٠`, async ({ page }) => {
    await hafiz(page, locale);
    const box = page.getByTestId("quran-day-suspended");
    await expect(box.getByRole("textbox")).toBeVisible();
    expect(await box.innerText()).not.toMatch(/[\u0600-\u06FF]/);
    await fits(page);
  });
}
