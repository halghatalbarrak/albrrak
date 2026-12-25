/** «اليوم القرآنيّ»: الاعتذار والإيقاف عند الإدارة والحافظ، وسجلّ الأيّام. بياناتٌ وهميّة. */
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

const SUM = { attended: 3, apologised: 1, absent: 1, suspended: 1 };
const VIEW = (admin: boolean) => ({
  admin,
  apologies: [{ id: "a1", studentId: "h3", name: "حافظ تجريبي ثالث", status: "PENDING", at: "2026-12-24T08:00:00.000Z", reason: admin ? "سفرٌ مع الأهل" : null, summary: SUM }],
  suspended: [
    { id: "s1", studentId: "h1", name: "حافظ تجريبي أول", at: "2026-12-25T15:00:00.000Z", hasExcuse: true, excuse: admin ? "كنت مريضاً ذلك اليوم" : null, apology: null, summary: SUM },
    { id: "s2", studentId: "h2", name: "حافظ تجريبي ثانٍ", at: "2026-12-25T15:00:00.000Z", hasExcuse: false, excuse: null, apology: admin ? "عندي اختبار" : null, summary: SUM },
  ],
  owed: [{ id: "s3", studentId: "h4", name: "حافظ تجريبي رابع", makeupDate: null, listenerId: "l1", listener: "مسمّع تجريبي أول" }, { id: "s5", studentId: "h6", name: "حافظ تجريبي سادس", makeupDate: "2026-01-01", listenerId: "l1", listener: "مسمّع تجريبي أول" }],
  decided: [{ id: "s4", studentId: "h5", name: "حافظ تجريبي خامس", decision: "EXPELLED", at: "2026-12-20T15:00:00.000Z", by: "إداريّ تجريبي", reason: "غيابٌ متكرّر" }],
  listeners: [{ id: "l1", name: "مسمّع تجريبي أول" }, { id: "l2", name: "مسمّع تجريبي ثانٍ" }],
});
const RECORD = (admin: boolean) => ({
  summary: SUM,
  days: [
    { dayId: "d3", at: "2026-12-25T06:00:00.000Z", makeup: false, status: "ABSENT", hizbs: [], apologies: [], suspension: { decision: null, hasExcuse: true, excuse: admin ? "كنت مريضاً ذلك اليوم" : null, by: null, at: null, reason: null, makeupDate: null } },
    { dayId: "d2", at: "2026-11-20T06:00:00.000Z", makeup: true, status: "ATTENDED", hizbs: [{ hizb: 1, errors: 2, doubts: 1, status: "done", listeners: ["مسمّع تجريبي أول"] }, { hizb: 2, errors: 4, doubts: 0, status: "stopped", listeners: ["مسمّع تجريبي أول"] }], apologies: [], suspension: null },
    { dayId: "d1", at: "2026-10-16T06:00:00.000Z", makeup: false, status: "APOLOGISED", hizbs: [], apologies: [{ id: "x", status: "ACCEPTED", reason: admin ? "سفرٌ مع الأهل" : null, by: "إداريّ تجريبي", at: "2026-10-15T06:00:00.000Z" }], suspension: null },
  ],
});
async function admin(page: Page, isAdmin: boolean, locale = "ar") {
  await setup(page, isAdmin ? { roles: ["SUPER_ADMIN"] } : { muddakirStaff: ["MANAGER"] }, locale);
  const sent: unknown[] = [];
  await page.route("**/api/muddakir/quran-day/absence", (r) => {
    if (r.request().method() === "POST") { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true } }); }
    return r.fulfill({ json: VIEW(isAdmin) });
  });
  await page.route("**/api/muddakir/quran-day/record?**", (r) => r.fulfill({ json: RECORD(isAdmin) }));
  await page.goto("/admin/muddakir/absence");
  return sent;
}

test("إدارة المنصّة تقرأ العذر والسجلّ، وتعيد بلا موعد، وتفصل بسبب، وتقبل الاعتذار", async ({ page }) => {
  const sent = await admin(page, true);
  const first = page.getByTestId("suspended").first();
  await expect(first).toContainText("كنت مريضاً ذلك اليوم");
  await expect(first).toContainText("حضر 3 · اعتذر 1 · غاب 1 · أُوقف 1");
  await expect(page.getByTestId("suspended").nth(1)).toContainText("اعتذاره قبل اليوم: عندي اختبار");
  await fits(page);
  await first.getByRole("button", { name: "إعادته" }).click();
  const modal = page.getByRole("dialog"), record = modal.getByTestId("record");
  await expect(record).toContainText("حضر 3 · اعتذر 1 · غاب 1 · أُوقف 1");
  await expect(record).toContainText("الحزب 2: أخطاء 4، شكوك 0 · توقّف · مسمّع تجريبي أول");
  await expect(record).toContainText("اعتذاره: سفرٌ مع الأهل · قُبل · بقرار إداريّ تجريبي");
  await expect(modal.locator('input[type="date"]')).toHaveCount(0);
  await modal.getByRole("button", { name: "إعادته" }).click();
  await expect(modal).toHaveCount(0);
  await first.getByRole("button", { name: "فصله" }).click();
  await expect(record).toBeVisible();
  await expect(modal.getByRole("button", { name: "فصله" })).toBeDisabled();
  await modal.getByLabel("السبب").fill("غيابٌ متكرّر");
  await modal.getByRole("button", { name: "فصله" }).click();
  await expect(modal).toHaveCount(0);
  await page.getByTestId("apology").getByRole("button", { name: "قبول" }).click();
  await expect.poll(() => sent).toEqual([{ action: "restore", id: "s1", reason: "" }, { action: "expel", id: "s1", reason: "غيابٌ متكرّر" }, { action: "accept", id: "a1" }]);
});

test("«خطأ في التحضير»: يشرح أثره ويُرسل، ولا يظهر لمدير البرنامج", async ({ page }) => {
  const sent = await admin(page, true);
  await page.getByTestId("suspended").first().getByRole("button", { name: "خطأ في التحضير" }).click();
  const modal = page.getByRole("dialog");
  await expect(modal).toContainText("ويُردّ ما خُصم من نقاطه");
  await fits(page);
  await modal.getByRole("button", { name: "كان حاضراً" }).click();
  await expect(modal).toHaveCount(0);
  expect(sent).toEqual([{ action: "attended", id: "s1", reason: "" }]);
});

test("مدير البرنامج يحدّد الموعد والمسمّع، ويطّلع على السجلّ بلا نصوص الأعذار ولا أزرار القرار", async ({ page }) => {
  const sent = await admin(page, false);
  await expect(page.getByRole("heading", { name: "بانتظار يوم تعويضي (2)" })).toBeVisible();
  await expect(page.getByTestId("owed").nth(1)).toContainText("مضى موعده");
  await expect(page.getByTestId("suspended").first()).toContainText("كتب عذره");
  await expect(page.getByTestId("suspended").nth(1)).toContainText("لم يكتب عذره");
  for (const name of ["إعادته", "خطأ في التحضير", "فصله", "قبول", "رفض"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  await fits(page);
  const modal = page.getByRole("dialog");
  await page.getByTestId("owed").first().getByRole("button", { name: "تحديد الموعد والمسمّع" }).click();
  await expect(modal.getByLabel("المسمّع")).toHaveValue("l1");
  await expect(modal.getByRole("button", { name: "حفظ الموعد" })).toBeDisabled();
  await modal.getByLabel("موعد اليوم التعويضيّ").fill("2099-01-02");
  await modal.getByLabel("المسمّع").selectOption("l2");
  await modal.getByRole("button", { name: "حفظ الموعد" }).click();
  await expect(modal).toHaveCount(0);
  expect(sent).toEqual([{ action: "schedule", id: "s3", date: "2099-01-02", listenerId: "l2" }]);
  await page.getByTestId("suspended").first().getByRole("button", { name: "سجلّه" }).click();
  await expect(modal.getByTestId("record")).toContainText("كتب عذره");
  await expect(modal).not.toContainText("كنت مريضاً");
});

const MINE = { suspension: null as object | null, apology: null as object | null, canApologise: false, makeup: null as { date: string | null } | null };
/** خادمٌ وهميّ: يغيّر حال الحافظ بما يُرسَل. */
async function mine(page: Page, start: Partial<typeof MINE>) {
  let current = { ...MINE, ...start };
  const sent: unknown[] = [];
  await page.route("**/api/muddakir/quran-day/mine", (r) => {
    if (r.request().method() === "POST") {
      const body = r.request().postDataJSON() as { action: string };
      sent.push(body);
      current = body.action === "excuse" ? { ...current, suspension: { excuseSent: true } } : { ...current, apology: { status: "PENDING" }, canApologise: false };
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({ json: current });
  });
  return sent;
}
async function hafiz(page: Page, locale = "ar") {
  await setup(page, { isMuddakirHafiz: true }, locale);
  await page.route("**/api/muddakir/today", (r) => r.fulfill({ status: 403, json: { key: "hafizSuspended" } }));
  const sent = await mine(page, { suspension: { excuseSent: false } });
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
  expect(sent).toEqual([{ action: "excuse", text: "كنت مريضاً" }]);
});

test("الحافظ يعتذر قبل اليوم من صفحته، ويرى أنّ عليه يوماً تعويضيّاً", async ({ page }) => {
  await setup(page, { isMuddakirHafiz: true });
  await page.route("**/api/muddakir/today", (r) => r.fulfill({ json: { phase: "TATHBIT", dayDate: "2026-12-25", status: "OPEN", ward: {
    dayDate: "2026-12-25", phase: "TATHBIT", degreeNo: 1, dailyJuz: 1, khatmaInDegree: 0, cumulativeKhatmat: 0, finishedLadder: false, status: "OPEN", reminderDay: "WEDNESDAY",
    wards: [{ fromJuz: 1, toJuz: 1, fromSurah: 1, fromAyah: 1, toSurah: 2, toAyah: 141 }],
  } } }));
  const sent = await mine(page, { canApologise: true, makeup: { date: null } });
  await page.goto("/muddakir");
  const box = page.getByTestId("quran-day-mine");
  await expect(box).toContainText("عليك يومٌ قرآنيٌّ تعويضيّ");
  await box.getByRole("button", { name: "الاعتذار عن اليوم القرآنيّ القادم" }).click();
  await box.getByLabel("سبب الاعتذار").fill("سفر");
  await fits(page);
  await press(page, "إرسال");
  await expect(box.getByRole("status")).toHaveText("الاعتذار عن اليوم القرآنيّ: ينتظر");
  expect(sent).toEqual([{ action: "apologise", text: "سفر" }]);
});

test("صفحة وليّ الأمر بلا اعتذارٍ ولا عذر", async ({ page }) => {
  await setup(page, { roles: ["GUARDIAN"] });
  let asked = 0;
  await page.route("**/api/muddakir/quran-day/**", (r) => { asked++; return r.fulfill({ status: 403, json: {} }); });
  await page.route("**/api/guardian/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/guardian/children", (r) => r.fulfill({ json: { pendingEventsCount: 0, pendingMarketCount: 0, children: [{
    studentId: "h1", name: "طالب تجريبي", programName: "مُدَّكِر", attendance: { status: null, noClass: false }, session: null, points: 0, nextStationLabel: null, todayPoints: 0, weekPoints: 0, khatmEstimate: null,
  }] } }));
  await page.goto("/guardian");
  await expect(page.getByTestId("attendance-h1")).toBeVisible();
  await expect(page.getByText("اليوم القرآنيّ", { exact: false })).toHaveCount(0);
  expect(asked).toBe(0);
});

for (const locale of ["en", "ru"]) {
  test(`شاشة الإدارة بلغة ${locale} على 360`, async ({ page }) => {
    await admin(page, false, locale);
    await expect(page.getByTestId("suspended")).toHaveCount(2);
    await fits(page);
    expect((await page.getByTestId("suspended").first().innerText()).replace("حافظ تجريبي أول", "")).not.toMatch(/[\u0600-\u06FF]/);
  });
  test(`شاشة الموقوف بلغة ${locale} على 360`, async ({ page }) => {
    await hafiz(page, locale);
    const box = page.getByTestId("quran-day-suspended");
    await expect(box.getByRole("textbox")).toBeVisible();
    expect(await box.innerText()).not.toMatch(/[\u0600-\u06FF]/);
    await fits(page);
  });
}
