/** «اليوم القرآنيّ» الحيّ: التحضير فالإطلاق عند المشرف والمدير، ولوحة المسمّع، ورقمها عند الحافظ. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
test.use({ serviceWorkers: "block", viewport: { width: 360, height: 780 } });

async function setup(page: Page, me: object, locale = "ar") {
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "A", roles: [], muddakirStaff: [], ...me } }));
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

const H = (i: number, more = {}) => ({ studentId: `h${i}`, name: `Hafiz ${i}`, status: "NONE", late: false, apology: false, done: 0, total: 4, visited: [], board: null, pinned: null, ...more });
const L = (i: number, more = {}) => ({ listenerId: `l${i}`, name: `Listener ${i}`, number: i, status: "OFF", turn: null, ...more });
const day = (launchedAt: string | null, paused = false) => ({ id: "d1", openedAt: "2026-12-25T06:00:00.000Z", launchedAt, paused });
const PREP = { day: day(null), boards: [L(1), L(2)], hafiz: [H(1, { status: "PRESENT" }), H(2), H(3, { apology: true })] };
const LIVE = {
  day: day("2026-12-25T06:30:00.000Z"),
  boards: [L(1, { status: "READY", turn: { studentId: "h1", name: "Hafiz 1", juzs: [1, 2], startedAt: new Date().toISOString(), done: 1, total: 4 } }), L(2, { status: "READY" }), L(3, { status: "PAUSED" })],
  hafiz: [H(1, { status: "PRESENT", board: 1 }), H(2, { status: "PRESENT", late: true, visited: [2], done: 2 }), H(3, { status: "PRESENT", done: 4 }), H(4, { status: "ABSENT" })],
};

async function live(page: Page, view: object, manage: boolean, locale = "ar") {
  await setup(page, { muddakirStaff: [manage ? "MANAGER" : "SUPERVISOR"] }, locale);
  const sent: unknown[] = [];
  await page.route("**/api/muddakir/quran-day", (r) => r.fulfill({ json: { days: [{ id: "d1", openedAt: "2026-12-25T06:00:00.000Z", closedAt: null, makeup: false, live: true }], dayId: "d1", makeupDue: 0, hafiz: [] } }));
  await page.route("**/api/muddakir/quran-day?closing=1", (r) => r.fulfill({ json: [] }));
  await page.route("**/api/muddakir/quran-day/live", (r) => {
    if (r.request().method() === "POST") sent.push(r.request().postDataJSON());
    return r.fulfill({ json: { manage, ...view } });
  });
  await page.goto("/admin/muddakir/quran-day");
  await expect(page.getByTestId("live-day")).toBeVisible({ timeout: 10_000 });
  return sent;
}
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

test("المشرف يحضّر ويُطلق، بلا فتحٍ ولا أرقام", async ({ page }) => {
  const sent = await live(page, PREP, false);
  await expect(page.getByTestId("live-state")).toContainText("حاضر 1 · غائب 0 · لم يُحضَّر 2");
  await press(page, "حاضر: Hafiz 2");
  await press(page, "غائب: Hafiz 2");
  await press(page, "حاضر: Hafiz 1"); // الضغطة الثانية ترفع التحضير
  await press(page, "حاضر: Listener 1");
  await press(page, "تحضير البقيّة حاضرين (1)"); // المعتذر لا يُحضَّر معهم
  await press(page, "إطلاق التوزيع");
  await expect.poll(() => sent).toEqual([
    { action: "attend", studentIds: ["h2"], status: "PRESENT" }, { action: "attend", studentIds: ["h2"], status: "ABSENT" }, { action: "attend", studentIds: ["h1"], status: "NONE" },
    { action: "board", listenerId: "l1", status: "READY" }, { action: "attend", studentIds: ["h2"], status: "PRESENT" }, { action: "launch" },
  ]);
  await expect(page.getByRole("button", { name: "إغلاق اليوم القرآنيّ" })).toHaveCount(0);
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await fits(page);
});

test("المدير بعد الإطلاق: اللوحات والانتظار، والنقل والإيقاف والأرقام", async ({ page }) => {
  const sent = await live(page, LIVE, true);
  const boards = page.getByTestId("live-board");
  await expect(boards.nth(0)).toContainText("الجزآن 1 و2");
  await expect(boards.nth(1)).toContainText("فارغة، تنتظر حافظاً");
  await expect(page.getByTestId("live-waiting").getByTestId("live-hafiz")).toHaveText(/Hafiz 2.*وصل متأخّراً.*مرّ على: 2/);
  await expect(page.getByTestId("live-finished")).toContainText("Hafiz 3");
  await expect(page.getByTestId("live-away")).toContainText("Hafiz 4");
  await fits(page);
  await boards.nth(0).getByRole("button", { name: "نقل" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Listener 2/ }).click();
  await boards.nth(0).getByRole("button", { name: "إعادته للانتظار" }).click();
  await boards.nth(0).getByRole("combobox").selectOption("2");
  await press(page, "إيقاف التوزيع");
  await press(page, "حاضر: Hafiz 4");
  await expect.poll(() => sent).toEqual([
    { action: "send", studentId: "h1", listenerId: "l2" }, { action: "end", studentId: "h1" }, { action: "board", listenerId: "l1", number: 2 },
    { action: "pause" }, { action: "attend", studentIds: ["h4"], status: "PRESENT" },
  ]);
});

test("الإغلاق يذكر من لم يُحضَّر", async ({ page }) => {
  await live(page, PREP, true);
  await expect(page.getByRole("button", { name: "إطلاق التوزيع" })).toBeDisabled(); // لا مسمّع حاضر
  await press(page, "إغلاق اليوم القرآنيّ");
  await expect(page.getByTestId("closing")).toContainText("لم يُحضَّر (1)");
});

const HIZBS = [{ hizb: 1, juz: 1, surah: 1, ayah: 1, ranges: [[1, 11]] }, { hizb: 2, juz: 1, surah: 2, ayah: 75, ranges: [[12, 21]] }];
async function listener(page: Page, locale = "ar") {
  await setup(page, { isListener: true }, locale);
  const events: { id: string; hizb: number; type: string; targetId: null; text: null; mine: boolean }[] = [], acts: unknown[] = [];
  let status = "READY", here = true;
  const view = () => ({ listenerId: "user-1", dayId: "d1", live: { number: 3, status, launched: true, paused: false, turnId: here ? "t1" : null }, hafiz: here ? [{ id: "h1", name: "Hafiz 1", pages: 21, memorized: [], hizbs: HIZBS, events }] : [] });
  await page.route("**/api/listener", (r) => r.fulfill({ json: view() }));
  await page.route("**/api/listener/events", (r) => {
    for (const e of (r.request().postDataJSON() as { events: { clientEventId: string; type: string; payload: { hizb: number } }[] }).events) events.push({ id: e.clientEventId, hizb: e.payload.hizb, type: e.type, targetId: null, text: null, mine: true });
    return r.fulfill({ json: { rejected: [] } });
  });
  await page.route("**/api/listener/turn", (r) => {
    const body = r.request().postDataJSON() as { action: string };
    acts.push(body);
    if (body.action === "finish") here = false; else status = body.action === "break" ? "PAUSED" : "READY";
    return r.fulfill({ json: view() });
  });
  await page.goto("/listener");
  await expect(page.getByTestId("my-board")).toContainText("3", { timeout: 10_000 });
  return { acts, events };
}

test("المسمّع: رقم لوحته، ومقطع من عنده، ثمّ «أرسل التالي» والاستراحة", async ({ page }) => {
  const { acts, events } = await listener(page);
  await expect(page.getByRole("heading", { name: "Hafiz 1" })).toBeVisible();
  await expect(page.getByRole("button", { name: "رجوع", exact: true })).toHaveCount(0);
  await press(page, "إنهاء المقطع قبل تمامه");
  await press(page, "إلغاء");
  await press(page, "أتمّ الحزب");
  await press(page, "أتمّ الحزب");
  await expect(page.getByText("انتهى المقطع.", { exact: false })).toBeVisible();
  await fits(page);
  await press(page, "أنهيت، أرسل التالي");
  await expect(page.getByTestId("board-wait")).toHaveText("لوحتك فارغة. يأتيك الحافظ التالي هنا وحده.");
  expect(events).toHaveLength(2); // وصلت الضغطات قبل الإنهاء
  await press(page, "استراحة");
  await expect(page.getByTestId("board-wait")).toContainText("أنت في استراحة");
  await press(page, "عدت، أرسل إليّ");
  await expect(page.getByTestId("board-wait")).toContainText("لوحتك فارغة");
  expect(acts).toEqual([{ action: "finish", turnId: "t1" }, { action: "break", turnId: null }, { action: "back", turnId: null }]);
});

for (const locale of ["en", "ru"])
  test(`الشاشتان بلغة ${locale} على 360 بلا عربيّة`, async ({ page }) => {
    await live(page, LIVE, true, locale);
    await fits(page);
    expect(await page.getByTestId("live-day").innerText()).not.toMatch(/[\u0600-\u06FF]/);
    await listener(page, locale);
    await fits(page);
    expect(await page.getByTestId("my-board").innerText()).not.toMatch(/[\u0600-\u06FF]/);
  });
