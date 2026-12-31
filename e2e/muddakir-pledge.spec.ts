/** تعهّد الحافظ بعد الغياب، وغياب لقاء الأربعاء، وحقل التاريخ في الجوال. بيانات وهميّة. */
import { devices, expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const NAME = "حافظ تجريبي";
async function open(page: Page, url: string, me: object, locale = "ar") {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: NAME, userId: "user-1", roles: [], muddakirStaff: [], ...me } }));
  await page.goto(url);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = (page: Page, name: string, fullPage = false) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage }) : null);
const SIGNED = { id: "p1", kind: "HASAD", signedAt: "2026-12-30T09:00:00.000Z" };

for (const [locale, words] of [["ar", "أتعهد ألا أتغيب مرة أخرى"], ["en", "I pledge not to miss it again"], ["ru", "Обязуюсь больше не пропускать"]] as const)
  test(`الحافظ (${locale}): لا يتجاوز التعهّد حتّى يوافق ويوقّع`, async ({ page }) => {
    let signed = false;
    const sent: { ref: string; strokes: number[][]; locale: string }[] = [];
    await page.route("**/api/muddakir/today", (r) => r.fulfill({ status: 403, json: { error: "x", key: "hafizPledgeDue" } }));
    await page.route("**/api/muddakir/pledge", (r) => {
      if (r.request().method() === "POST") { sent.push(r.request().postDataJSON()); signed = true; return r.fulfill({ status: 201, json: SIGNED }); }
      return r.fulfill({ json: signed ? { pending: null, waiting: false, signed: [SIGNED] } : { pending: { kind: "HASAD", ref: "s1", name: NAME }, waiting: false, signed: [] } });
    });
    await open(page, "/muddakir", { roles: ["STUDENT"], isMuddakirHafiz: true }, locale);
    const gate = page.getByTestId("pledge-gate"), save = gate.locator("button").nth(1), clear = gate.locator("button").first();
    await expect(gate).toContainText(words);
    await expect(gate).toContainText(NAME);
    await gate.getByRole("checkbox").check();
    await expect(save).toBeDisabled(); // وافق ولم يوقّع
    const pad = page.getByTestId("signature-pad");
    const draw = async () => {
      const b = (await pad.boundingBox())!;
      await page.mouse.move(b.x + 60, b.y + 40); await page.mouse.down();
      for (const [x, y] of [[90, 90], [130, 40], [170, 95], [220, 50], [270, 80]] as const) await page.mouse.move(b.x + x, b.y + y);
      await page.mouse.up();
    };
    await draw();
    await expect(save).toBeEnabled();
    await clear.click();
    await expect(save).toBeDisabled();
    await expect(pad.locator("path")).toHaveCount(0);
    await draw();
    expect(await overflow(page)).toBe(0);
    await shot(page, `gate-${locale}`);
    await save.click();
    await expect(gate).toHaveCount(0);
    expect(sent).toMatchObject([{ ref: "s1", locale }]);
    expect(sent[0]!.strokes[0]!.length).toBeGreaterThan(6);
  });

test("الحافظ الموقوف عن اللقاء: وقّع وينتظر الموافقة", async ({ page }) => {
  await page.route("**/api/muddakir/today", (r) => r.fulfill({ status: 403, json: { error: "x", key: "hafizMeetingStopped" } }));
  await page.route("**/api/muddakir/pledge", (r) => r.fulfill({ json: { pending: null, waiting: true, signed: [{ ...SIGNED, kind: "MEETING" }] } }));
  await open(page, "/muddakir", { roles: ["STUDENT"], isMuddakirHafiz: true });
  await expect(page.getByTestId("my-pledges")).toContainText("بانتظار موافقة الإدارة");
  await expect(page.getByTestId("pledge-gate")).toHaveCount(0);
  await shot(page, "waiting");
});

test("مستند التعهّد: النصّ والتوقيع والتاريخ، ويُحفظ PDF", async ({ page }) => {
  await page.route("**/api/muddakir/pledge?**", (r) => r.fulfill({ json: { ...SIGNED, name: NAME, locale: "ar", text: `أنا ${NAME}، غبت عن برنامج الحصاد. أتعهد ألا أتغيب مرة أخرى، وأن أعتذر قبل الموعد إن منعني عذر. وأعلم أن تكرار الغياب يستبعدني من البرنامج.`, strokes: [[100, 200, 250, 90, 400, 300, 600, 120, 850, 220]] } }));
  await open(page, "/muddakir/pledge/p1", { roles: ["SUPER_ADMIN"] });
  const doc = page.getByTestId("pledge-doc");
  await expect(doc).toContainText("غبت عن برنامج الحصاد");
  await expect(doc.locator("path")).toHaveCount(1);
  await shot(page, "doc", true);
  await page.evaluate(() => { window.print = () => { document.body.dataset.printed = "1"; }; });
  await page.getByRole("button", { name: "حفظ PDF" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "1");
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "حفظ PDF" })).toBeHidden();
  await expect(doc).toBeVisible();
});

const HISTORY = { last: "ABSENT", pledge: SIGNED, due: true };
const SUM = { attended: 1, apologised: 0, absent: 2, suspended: 2 };
const VIEW = (admin: boolean) => ({
  admin, schedules: !admin, apologies: [], decided: [], listeners: [{ id: "l1", name: "مسمّع تجريبي" }],
  suspended: [{ id: "s1", studentId: "h1", name: `${NAME} 1`, at: "2026-12-25T15:00:00.000Z", hasExcuse: false, excuse: null, apology: null, messages: 0, fresh: 0, chat: admin ? { state: "NEW", last: null } : null, summary: SUM, history: HISTORY }],
  owed: [{ id: "s2", studentId: "h2", name: `${NAME} 2`, makeupDate: null, listenerId: null, listener: null, history: { last: "ABSENT", pledge: null, due: false } }],
  meeting: { start: "2026-12-31", term: "2026-12-31", rows: [
    { studentId: "h3", name: `${NAME} 3`, days: ["2027-01-20", "2027-01-13", "2027-01-06"], stop: null, due: true },
    { studentId: "h4", name: `${NAME} 4`, days: ["2027-01-13", "2027-01-06"], stop: { id: "m4", pledge: { ...SIGNED, id: "p4", kind: "MEETING" } }, due: false },
    { studentId: "h5", name: `${NAME} 5`, days: ["2027-01-13", "2027-01-06"], stop: { id: "m5", pledge: null }, due: false },
  ] },
});
for (const locale of ["ar", "en", "ru"])
  test(`الإدارة (${locale}): إعادةٌ بلا موعد، وموافقةٌ على من وقّع، واستبعاد المستحقّ بتأكيد`, async ({ page }) => {
    const sent: unknown[] = [];
    await page.route("**/api/muddakir/quran-day/absence", (r) => {
      if (r.request().method() === "POST") { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true } }); }
      return r.fulfill({ json: VIEW(true) });
    });
    await open(page, "/admin/muddakir/absence", { roles: ["SUPER_ADMIN"] }, locale);
    await expect(page.getByTestId("owed").locator("button")).toHaveCount(1); // سجلّه وحده، والموعد لمدير مُدَّكِر
    const rows = page.getByTestId("meeting-absence");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(2).locator("button")).toHaveCount(0); // لم يوقّع
    expect(await overflow(page)).toBe(0);
    await shot(page, `admin-${locale}`, true);
    await rows.nth(1).getByRole("button").first().click();
    await expect.poll(() => sent).toEqual([{ action: "approveMeeting", id: "m4" }]);
    await rows.first().getByRole("button").click();
    await page.getByRole("dialog").locator("button[type=submit]").click();
    await expect.poll(() => sent.at(-1)).toEqual({ action: "exclude", id: "h3" });
  });

test("مدير مُدَّكِر: يحدّد الموعد ولا يستبعد ولا يوافق", async ({ page }) => {
  await page.route("**/api/muddakir/quran-day/absence", (r) => r.fulfill({ json: VIEW(false) }));
  await open(page, "/admin/muddakir/absence", { muddakirStaff: ["MANAGER"] });
  await expect(page.getByTestId("owed").getByRole("button", { name: "تحديد الموعد والمسمّع" })).toBeVisible();
  await expect(page.getByTestId("meeting-absence")).toHaveCount(3);
  for (const name of ["استبعاد", "موافقة على عودته"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
});

test.describe("في الجوال", () => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- المتصفّح يحدّده المشروع
  const { defaultBrowserType, ...phone } = devices["Pixel 7"];
  test.use(phone);
  for (const [locale, order] of [["ar", "يوم / شهر / سنة"], ["en", "day / month / year"], ["ru", "день / месяц / год"]] as const)
    test(`حقل التاريخ (${locale}): نصّه مرتّب، والتاريخ يومٌ ثمّ شهرٌ ثمّ سنة`, async ({ page }) => {
      await page.route("**/api/muddakir/quran-day/absence", (r) => r.fulfill({ json: VIEW(false) }));
      await open(page, "/admin/muddakir/absence", { muddakirStaff: ["MANAGER"] }, locale);
      await page.getByTestId("owed").locator("button").first().click();
      const dialog = page.getByRole("dialog"), field = dialog.locator("input[type=date]"), text = dialog.locator("[data-date-text]");
      await expect(text).toHaveAttribute("data-date-text", order);
      await shot(page, `date-empty-${locale}`);
      await field.fill("2099-01-25");
      await expect(text).toHaveAttribute("data-date-text", "25/01/2099");
      await expect(text).toHaveCSS("direction", "ltr");
      expect(await field.evaluate((el) => { const a = el.getBoundingClientRect(), b = el.nextElementSibling!.getBoundingClientRect(); return Math.abs(a.height - b.height) + Math.abs(a.width - b.width); })).toBeLessThan(2);
      await shot(page, `date-full-${locale}`);
    });
});
