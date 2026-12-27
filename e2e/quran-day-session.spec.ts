/** «اليوم القرآنيّ»: شاشة التسميع عند المسمّع، وفتح اليوم وتقريره عند المدير. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const HIZBS = [
  { hizb: 1, juz: 1, surah: 1, ayah: 1, ranges: [[1, 11]] }, { hizb: 2, juz: 1, surah: 2, ayah: 75, ranges: [[12, 21]] },
  { hizb: 59, juz: 30, surah: 78, ayah: 1, ranges: [[582, 591]] },
];
interface Sent { clientEventId: string; type: string; payload: { studentId: string; hizb: number; targetId?: string; text?: string } }

async function setup(page: Page, me: object | null, locale = "ar") {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  if (me) await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", roles: [], muddakirStaff: [], ...me } }));
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

/** خادمٌ وهميّ يحفظ ما يصله ويعيده، ويُقطع حين نشاء. */
async function listener(page: Page, before: object[] = [], locale = "ar") {
  await setup(page, { isListener: true }, locale);
  const server = { down: false, open: true, sent: [] as Sent[] };
  await page.route("**/api/listener", (r) => {
    if (server.down) return r.abort();
    const mine = server.sent.map((e) => ({ id: e.clientEventId, hizb: e.payload.hizb, type: e.type, targetId: e.payload.targetId ?? null, text: e.payload.text ?? null, mine: true }));
    return r.fulfill({ json: { listenerId: "user-1", dayId: server.open ? "d1" : null, hafiz: [
      { id: "h1", name: "حافظ تجريبي أول", pages: 31, memorized: [{ from: 1, to: 21, fromSurah: 1, toSurah: 2 }], ...(server.open ? { hizbs: HIZBS, events: [...before, ...mine] } : {}) },
    ] } });
  });
  await page.route("**/api/listener/events", (r) => {
    if (server.down) return r.abort();
    for (const e of (r.request().postDataJSON() as { events: Sent[] }).events) if (!server.sent.some((x) => x.clientEventId === e.clientEventId)) server.sent.push(e);
    return r.fulfill({ json: { rejected: [] } });
  });
  await page.goto("/listener");
  return server;
}
const enter = (page: Page) => page.getByTestId("listener-hafiz").click();
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const errors = (page: Page) => page.getByTestId("errors").locator("b");
const doubts = (page: Page) => page.getByTestId("doubts").locator("b");
const card = (page: Page) => page.getByTestId("hizb-card");

test("الخطأ الرابع يوقف الحزب وينتقل، والتراجع يعيده، والإتمام ينتقل", async ({ page }) => {
  const server = await listener(page);
  await enter(page);
  await expect(card(page)).toContainText("من الفاتحة 1 · ص 1–11");
  for (let i = 0; i < 3; i++) await press(page, "خطأ");
  await expect(errors(page)).toHaveText("3 من 4");
  await fits(page);
  await press(page, "خطأ");
  await expect(page.getByRole("status").filter({ hasText: "توقّف الحزب 1: أخطاؤه 4 وشكوكه 0. انتقلت إلى الحزب 2." })).toBeVisible();
  await expect(card(page).getByRole("heading")).toHaveText("الحزب 2");
  await press(page, "تراجع");
  await expect(card(page).getByRole("heading")).toHaveText("الحزب 1");
  await expect(errors(page)).toHaveText("3 من 4");
  await press(page, "أتمّ الحزب");
  await expect(card(page).getByRole("heading")).toHaveText("الحزب 2");
  await press(page, "أتمّ الحزب");
  await expect(card(page).getByRole("heading")).toHaveText("الحزب 59");
  await expect(page.getByRole("button", { name: /الحزب 60/ })).toBeDisabled();
  await press(page, "أتمّ الحزب");
  await expect(page.getByText("انتهى تسميع محفوظه كلّه.", { exact: false })).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("حُفظت كلّ الضغطات");
  expect(server.sent.map((e) => e.type)).toEqual(["ERROR", "ERROR", "ERROR", "ERROR", "UNDO", "DONE", "DONE", "DONE"]);
  await press(page, "رجوع");
  await expect(page.getByTestId("listener-hafiz")).toContainText("الأحزاب المنتهية: 3 من 3");
});

test("الشكّ: استدرك شكّ، وانتهاء العشر ثوانٍ خطأٌ فقط، والسادس يوقف", async ({ page }) => {
  await page.clock.install();
  const server = await listener(page);
  await enter(page);
  await press(page, "شكّ");
  await expect(page.getByTestId("countdown")).toHaveText("10");
  await page.clock.runFor(3_100);
  await expect(page.getByTestId("countdown")).toHaveText("7");
  await press(page, "استدرك");
  await expect(doubts(page)).toHaveText("1 من 6");
  await expect(errors(page)).toHaveText("0 من 4");
  await press(page, "شكّ");
  await page.clock.runFor(9_000);
  await expect(errors(page)).toHaveText("0 من 4");
  await page.clock.runFor(1_500);
  await expect(errors(page)).toHaveText("1 من 4");
  await expect(doubts(page)).toHaveText("1 من 6");
  await press(page, "شكّ");
  await press(page, "لم يستدرك");
  await expect(errors(page)).toHaveText("2 من 4");
  await press(page, "شكّ");
  await press(page, "تراجع");
  await expect(page.getByTestId("countdown")).toHaveCount(0);
  await page.clock.runFor(12_000);
  await expect(errors(page)).toHaveText("2 من 4");
  for (let i = 0; i < 5; i++) { await press(page, "شكّ"); await press(page, "استدرك"); }
  await expect(page.getByRole("status").filter({ hasText: "توقّف الحزب 1: أخطاؤه 2 وشكوكه 6." })).toBeVisible();
  await expect.poll(() => server.sent.filter((e) => e.type === "MISSED").length).toBe(2);
});

test("انقطاع الشبكة: الضغطات تبقى في الجوال بعد إعادة التحميل، وتُرسل مرّةً حين تعود", async ({ page }) => {
  const server = await listener(page);
  await enter(page);
  await press(page, "خطأ");
  await expect(page.getByTestId("save-state")).toHaveText("حُفظت كلّ الضغطات");
  server.down = true;
  await press(page, "خطأ");
  await page.getByLabel("ملاحظة على الحزب").fill("ملاحظة تجريبيّة");
  await press(page, "حفظ الملاحظة");
  await expect(page.getByTestId("save-state")).toContainText("(2)");
  await expect(errors(page)).toHaveText("2 من 4");
  expect(server.sent).toHaveLength(1);
  await page.reload();
  await expect(page.getByText("تعذّر التحميل.")).toBeVisible();
  server.down = false;
  await press(page, "أعد المحاولة");
  await expect(errors(page)).toHaveText("2 من 4");
  await expect(page.getByLabel("ملاحظة على الحزب")).toHaveValue("ملاحظة تجريبيّة");
  await expect(page.getByTestId("save-state")).toHaveText("حُفظت كلّ الضغطات");
  expect(server.sent.map((e) => e.type)).toEqual(["ERROR", "ERROR", "NOTE"]);
});

test("يكمل المسمّع الجديد من حيث توقّف غيره، ولا يتراجع عن ضغطاته", async ({ page }) => {
  const by = (id: string, hizb: number, type: string) => ({ id, hizb, type, targetId: null, text: null, mine: false });
  const server = await listener(page, [by("a", 1, "DONE"), by("b", 2, "ERROR"), by("c", 2, "DOUBT")]);
  await enter(page);
  await expect(card(page).getByRole("heading")).toHaveText("الحزب 2");
  await expect(page.getByText("شكٌّ لم يُحسم. هل استدرك؟")).toBeVisible();
  await expect(page.getByRole("button", { name: "تراجع", exact: true })).toBeDisabled();
  await press(page, "استدرك");
  await expect(doubts(page)).toHaveText("1 من 6");
  await expect(errors(page)).toHaveText("1 من 4");
  await expect.poll(() => server.sent[0]).toMatchObject({ type: "RECOVERED", payload: { targetId: "c", hizb: 2, studentId: "h1" } });
});

test("اليوم المغلق: القائمة وحدها بلا تسميع", async ({ page }) => {
  const server = await listener(page);
  await expect(page.getByText("اليوم القرآنيّ مفتوح.", { exact: false })).toBeVisible();
  server.open = false;
  await page.reload();
  await expect(page.getByText("اليوم القرآنيّ مغلقٌ الآن.", { exact: false })).toBeVisible();
  await expect(page.getByTestId("listener-hafiz").getByRole("button")).toHaveCount(0);
});

const REPORT = { days: [{ id: "d1", openedAt: "2026-12-25T06:00:00.000Z", closedAt: null }], dayId: "d1", hafiz: [
  { studentId: "h1", name: "حافظ تجريبي أول", listener: "مسمّع تجريبي ثانٍ", hizbs: [
    { hizb: 1, juz: 1, surah: 1, ayah: 1, errors: 1, doubts: 2, status: "done", note: "", pending: false, listeners: ["مسمّع تجريبي أول"] },
    { hizb: 2, juz: 1, surah: 2, ayah: 75, errors: 4, doubts: 1, status: "stopped", note: "يراجع أواخر الحزب", pending: false, listeners: ["مسمّع تجريبي أول", "مسمّع تجريبي ثانٍ"] },
    { hizb: 3, juz: 2, surah: 2, ayah: 142, errors: 0, doubts: 1, status: "active", note: "", pending: true, listeners: ["مسمّع تجريبي ثانٍ"] },
    { hizb: 4, juz: 2, surah: 2, ayah: 203, errors: 0, doubts: 0, status: "new", note: "", pending: false, listeners: [] },
  ] },
] };

async function director(page: Page, locale = "ar", start: object = REPORT, lists: object[][] = [[]]) {
  await setup(page, { muddakirStaff: ["MANAGER"] }, locale);
  const sent: unknown[] = [];
  let current = start;
  await page.route("**/api/muddakir/quran-day**", (r) => {
    if (r.request().method() === "POST") { sent.push(r.request().postDataJSON()); current = sent.length === 1 && start !== REPORT ? REPORT : { ...REPORT, days: [{ ...REPORT.days[0], closedAt: "2026-12-25T12:00:00.000Z" }] }; return r.fulfill({ json: { ok: true } }); }
    return r.fulfill({ json: r.request().url().includes("closing=1") ? (lists.length > 1 ? lists.shift() : lists[0]) : current });
  });
  await page.goto("/admin/muddakir/quran-day");
  return sent;
}

test("المدير يفتح اليوم ويغلقه، ويقرأ التقرير ويطبعه", async ({ page }) => {
  await page.addInitScript(() => { window.print = () => { document.title = "printed"; }; });
  const sent = await director(page, "ar", { days: [], dayId: null, hafiz: [] });
  await expect(page.getByText("لم يُفتح يومٌ قرآنيّ بعد.")).toBeVisible();
  await press(page, "فتح اليوم القرآنيّ");
  const report = page.getByTestId("report-hafiz");
  await expect(report).toContainText("أتمّ 1 · توقّف 1 · لم يكتمل 1 · لم يُسمَّع 1");
  await expect(report.getByRole("row").filter({ hasText: "الجزء 1" }).nth(1)).toHaveText(/2.*4.*1.*توقّف.*مسمّع تجريبي أول · مسمّع تجريبي ثانٍ/);
  await expect(report).toContainText("يراجع أواخر الحزب");
  await fits(page);
  await press(page, "طباعة");
  expect(await page.title()).toBe("printed");
  await page.emulateMedia({ media: "print" });
  await expect(report).toBeVisible();
  await expect(page.getByTestId("day-state")).toBeHidden();
  await expect(page.getByTestId("report-logos").getByRole("img")).toHaveCount(2);
  await expect(page.getByTestId("print-logos")).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await press(page, "إغلاق اليوم القرآنيّ");
  await expect(page.getByTestId("closing")).toContainText("لن يُوقَف أحد");
  await page.getByTestId("closing").getByRole("button", { name: "إغلاق اليوم القرآنيّ" }).click();
  await expect(page.getByTestId("day-state")).toContainText("مغلق");
  await expect(report).toBeVisible();
  expect(sent).toEqual([{ action: "open" }, { action: "close", confirmed: [] }]);
});

test("قبل الإغلاق تظهر قائمة من سيُوقَفون، وإن تغيّرت أُعيد عرضها", async ({ page }) => {
  const a = { studentId: "h1", name: "حافظ تجريبي أول", listener: "مسمّع تجريبي أول", apologyPending: true }, b = { ...a, studentId: "h2", name: "حافظ تجريبي ثانٍ", apologyPending: false };
  const sent = await director(page, "ar", REPORT, [[a], [a, b]]);
  const box = page.getByTestId("closing");
  await press(page, "إغلاق اليوم القرآنيّ");
  await expect(box.getByRole("listitem")).toHaveText(/حافظ تجريبي أول.*مسمّع تجريبي أول.*له اعتذارٌ لم يُبتّ فيه/);
  await fits(page);
  await box.getByRole("button", { name: "إلغاء" }).click();
  await expect(box).toHaveCount(0);
  expect(sent).toEqual([]);
  await press(page, "إغلاق اليوم القرآنيّ");
  await expect(box.getByRole("listitem")).toHaveCount(2);
  await page.route("**/api/muddakir/quran-day", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 400, json: { key: "quranDayListChanged" } }) : r.fallback()), { times: 1 });
  await box.getByRole("button", { name: "إغلاق وإيقاف (2)" }).click();
  await expect(box.getByRole("alert")).toHaveText("تغيّرت القائمة. راجعها ثمّ أكّد.");
  await box.getByRole("button", { name: "إغلاق وإيقاف (2)" }).click();
  await expect(page.getByTestId("day-state")).toContainText("مغلق");
  expect(sent).toEqual([{ action: "close", confirmed: ["h1", "h2"] }]);
});

test("يُفتح يومٌ تعويضيّ حين يحين موعد أحد", async ({ page }) => {
  const sent = await director(page, "ar", { days: [], dayId: null, makeupDue: 2, hafiz: [] });
  await press(page, "فتح يومٍ تعويضيّ (2)");
  await expect(page.getByTestId("report-hafiz")).toBeVisible();
  expect(sent).toEqual([{ action: "open", makeup: true }]);
});

for (const locale of ["en", "ru"])
  test(`شاشتا التسميع والتقرير بلغة ${locale} على 360`, async ({ page }) => {
    await listener(page, [], locale);
    await enter(page);
    await expect(card(page)).toBeVisible();
    await fits(page);
    expect((await card(page).innerText()).replace("الفاتحة", "")).not.toMatch(/[\u0600-\u06FF]/);
    await director(page, locale);
    await expect(page.getByTestId("report-hafiz")).toBeVisible();
    await fits(page);
    expect(await page.getByTestId("day-state").innerText()).not.toMatch(/[\u0600-\u06FF]/);
  });

test("الحزب المتوقّف يُكمله المسمّع بأخطائه إن شاء", async ({ page }) => {
  const server = await listener(page);
  await enter(page);
  for (let i = 0; i < 4; i++) await press(page, "خطأ");
  await page.getByRole("button", { name: /الحزب 1/ }).click();
  await press(page, "أكمل تسميع الحزب");
  await press(page, "خطأ");
  await expect(errors(page)).toHaveText("5 من 4");
  await expect(card(page).getByRole("heading")).toHaveText("الحزب 1");
  await fits(page);
  await press(page, "أتمّ الحزب");
  await expect(card(page).getByRole("heading")).toHaveText("الحزب 2");
  await expect.poll(() => server.sent.map((e) => e.type)).toEqual(["ERROR", "ERROR", "ERROR", "ERROR", "ERROR", "DONE"]);
  await page.getByRole("button", { name: /الحزب 1 / }).click();
  await expect(card(page)).toContainText("أكمله بعد أن توقّف، فيُحسب في نقاطه.");
  await expect(page.getByRole("button", { name: "أكمل تسميع الحزب" })).toHaveCount(0);
});
