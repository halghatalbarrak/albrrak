/** «برنامج الحصاد»: الاعتذار والإيقاف عند الإدارة والحافظ، وسجلّ الأيّام. بياناتٌ وهميّة. */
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
    Storage.prototype.getItem = function (key: string) { return key === "albrrak.theme" ? "light" : key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", roles: [], muddakirStaff: [], ...me } }));
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
/** لقطةٌ للمراجعة، حين يُطلب مكانها. */
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
}
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

const SUM = { attended: 3, apologised: 1, absent: 1, suspended: 1 };
const VIEW = (admin: boolean) => ({
  admin,
  apologies: [{ id: "a1", studentId: "h3", name: "حافظ تجريبي ثالث", status: "PENDING", at: "2026-12-24T08:00:00.000Z", reason: admin ? "سفرٌ مع الأهل" : null, summary: SUM }],
  suspended: [
    { id: "s1", studentId: "h1", name: "حافظ تجريبي أول", at: "2026-12-25T15:00:00.000Z", hasExcuse: true, excuse: admin ? "كنت مريضاً ذلك اليوم" : null, apology: null, messages: admin ? 2 : 0, fresh: admin ? 2 : 0, chat: admin ? { state: "WAITING", last: { at: "2026-12-25T18:00:00.000Z", kind: "EXCUSE", from: "HAFIZ", mine: false, by: null, body: "كنت مريضاً ذلك اليوم" } } : null, summary: SUM },
    { id: "s2", studentId: "h2", name: "حافظ تجريبي ثانٍ", at: "2026-12-25T15:00:00.000Z", hasExcuse: false, excuse: null, apology: admin ? "عندي اختبار" : null, messages: 0, fresh: 0, chat: admin ? { state: "NEW", last: null } : null, summary: SUM },
  ],
  owed: [{ id: "s3", studentId: "h4", name: "حافظ تجريبي رابع", makeupDate: null, listenerId: "l1", listener: "مسمّع تجريبي أول" }, { id: "s5", studentId: "h6", name: "حافظ تجريبي سادس", makeupDate: "2026-01-01", listenerId: "l1", listener: "مسمّع تجريبي أول" }],
  decided: [{ id: "s4", studentId: "h5", name: "حافظ تجريبي خامس", decision: "EXPELLED", at: "2026-12-20T15:00:00.000Z", by: "إداريّ تجريبي", reason: "غيابٌ متكرّر", chat: false }],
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

test("إدارة المنصّة تقرأ العذر والسجلّ، وتعيد بلا موعد، وتنتقل إلى الفصل، وتقبل الاعتذار", async ({ page }) => {
  const sent = await admin(page, true);
  const first = page.getByTestId("suspended").first();
  await expect(first).toContainText("كنت مريضاً ذلك اليوم");
  await expect(page.getByTestId("suspended").nth(1)).toContainText("اعتذاره: عندي اختبار");
  await fits(page);
  await first.getByRole("button", { name: "إعادته" }).click();
  const modal = page.getByRole("dialog"), record = modal.getByTestId("record");
  await expect(record).toContainText("حضر 3 · اعتذر 1 · غاب 1 · أُوقف 1");
  await expect(record).toContainText("الحزب 2: أخطاء 4، شكوك 0 · توقّف · مسمّع تجريبي أول");
  await expect(record).toContainText("اعتذاره: سفرٌ مع الأهل · قُبل · بقرار إداريّ تجريبي");
  await expect(modal.locator('input[type="date"]')).toHaveCount(0);
  await modal.getByRole("button", { name: "إعادته" }).click();
  await expect(modal).toHaveCount(0);
  await first.getByRole("button", { name: "المزيد" }).click();
  await expect(first.getByRole("link", { name: "فصله" })).toHaveAttribute("href", "/admin/muddakir/expel?hafiz=h1");
  await page.getByTestId("apology").getByRole("button", { name: "قبول" }).click();
  await expect.poll(() => sent).toEqual([{ action: "restore", id: "s1", reason: "" }, { action: "accept", id: "a1" }]);
});

test("«خطأ في التحضير»: يشرح أثره ويُرسل، ولا يظهر لمدير البرنامج", async ({ page }) => {
  const sent = await admin(page, true);
  await page.getByTestId("suspended").first().getByRole("button", { name: "المزيد" }).click();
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

const MINE = { suspension: null as object | null, apology: null as object | null, canApologise: false, pastChat: false, makeup: null as { date: string | null } | null };
/** خادمٌ وهميّ: يغيّر حال الحافظ بما يُرسَل. */
async function mine(page: Page, start: Partial<typeof MINE>) {
  let current = { ...MINE, ...start };
  const sent: unknown[] = [];
  await page.route("**/api/muddakir/quran-day/mine", (r) => {
    if (r.request().method() === "POST") {
      sent.push(r.request().postDataJSON());
      current = { ...current, apology: { status: "PENDING" }, canApologise: false };
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({ json: current });
  });
  return sent;
}

type Line = { id: string; at: string; kind: string; from: string; mine: boolean; by: string | null; body: string | null; fresh: boolean };
/** محادثةٌ وهميّة: ما يُرسَل يُضاف إليها. */
async function chatServer(page: Page, asAdmin: boolean, lines: Line[] = []) {
  const chat = { id: "s1", studentId: "h1", name: "حافظ تجريبي أول", suspendedAt: "2026-12-25T15:00:00.000Z", decision: null as string | null, decidedAt: null, lines };
  const sent: unknown[] = [];
  await page.route("**/api/muddakir/quran-day/chat**", (r) => {
    if (r.request().url().includes("alert=")) return r.fulfill({ json: { admin: asAdmin ? 2 : 0, mine: asAdmin ? 0 : 1 } });
    if (r.request().method() === "POST") {
      const body = r.request().postDataJSON() as { text?: string; action?: string };
      sent.push(body);
      chat.lines = [...chat.lines, { id: `n${sent.length}`, at: "2026-12-26T18:30:00.000Z", kind: body.action === "keep" ? "KEPT" : chat.lines.length ? "MESSAGE" : "EXCUSE", from: asAdmin ? "ADMIN" : "HAFIZ", mine: true, by: asAdmin ? "إداريّ تجريبي" : null, body: body.text ?? null, fresh: false }];
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({ json: { chat } });
  });
  return { sent, chat };
}
const EXCUSE: Line = { id: "s1", at: "2026-12-25T18:00:00.000Z", kind: "EXCUSE", from: "HAFIZ", mine: false, by: null, body: "كنت مريضاً ذلك اليوم", fresh: true };
const REPLY: Line = { id: "m1", at: "2026-12-26T09:15:00.000Z", kind: "MESSAGE", from: "ADMIN", mine: false, by: null, body: "سلامتك. هل تستطيع الحضور يوم الجمعة؟", fresh: true };

async function hafiz(page: Page, locale = "ar", lines: Line[] = []) {
  await setup(page, { isMuddakirHafiz: true }, locale);
  await page.route("**/api/muddakir/today", (r) => r.fulfill({ status: 403, json: { key: "hafizSuspended" } }));
  await mine(page, { suspension: { excuseSent: false } });
  const server = await chatServer(page, false, lines);
  await page.goto("/muddakir");
  return server;
}

test("الموقوف يكتب عذره، ثمّ يردّ من الشاشة نفسها مراراً، ويُنبَّه إلى ردّ الإدارة", async ({ page }) => {
  const { sent, chat } = await hafiz(page);
  const box = page.getByTestId("quran-day-suspended");
  await expect(box.getByRole("heading")).toHaveText("رسائل الإدارة");
  await expect(box).toContainText("تم إيقافك لأنك لم تحضر برنامج الحصاد");
  await expect(box.getByRole("button", { name: "إرسال" })).toBeDisabled();
  await box.getByLabel("اكتب عذرك").fill("كنت مريضاً");
  await fits(page);
  await box.getByRole("button", { name: "إرسال" }).click();
  await expect(box.locator("[data-line]")).toHaveCount(1);
  for (const text of ["نعم أستطيع", "ومعي تقرير"]) {
    await box.getByLabel("اكتب رسالتك").fill(text);
    await box.getByRole("button", { name: "إرسال" }).click();
    await expect(box.getByRole("textbox")).toHaveValue("");
  }
  chat.lines = [...chat.lines, { ...REPLY, at: "2026-12-26T18:40:00.000Z" }];
  await expect(box.locator("[data-line]")).toHaveCount(4, { timeout: 14_000 }); // تتحدّث وحدها كلّ 10 ثوانٍ
  await expect(box.getByRole("status")).toHaveText("وصلت رسالة جديدة.");
  await expect(box).toContainText("سلامتك. هل تستطيع الحضور يوم الجمعة؟");
  await fits(page);
  await shot(page, "chat-hafiz");
  expect(sent).toEqual([{ text: "كنت مريضاً" }, { text: "نعم أستطيع" }, { text: "ومعي تقرير" }]);
});

test("الإدارة: المحادثة والردّ الجاهز، ثمّ إبقاؤه، ثمّ إعادته فاختيار الموعد والمسمّع فوراً", async ({ page }) => {
  await setup(page, { roles: ["SUPER_ADMIN"] });
  let restored = false;
  const actions: unknown[] = [];
  const server = await chatServer(page, true, [EXCUSE, { ...REPLY, id: "m2", from: "HAFIZ", body: "وأعتذر عن التأخّر في الكتابة" }]);
  await page.route("**/api/muddakir/quran-day/record?**", (r) => r.fulfill({ json: RECORD(true) }));
  await page.route("**/api/muddakir/quran-day/absence", (r) => {
    if (r.request().method() === "POST") {
      const body = r.request().postDataJSON() as { action: string };
      actions.push(body);
      if (body.action === "restore") { restored = true; server.chat.decision = "RESTORED"; }
      return r.fulfill({ json: { ok: true } });
    }
    const v = VIEW(true);
    return r.fulfill({ json: restored ? { ...v, suspended: v.suspended.slice(1), owed: [{ id: "s1", studentId: "h1", name: "حافظ تجريبي أول", makeupDate: null, listenerId: "l1", listener: "مسمّع تجريبي أول" }, ...v.owed] } : v });
  });
  await page.goto("/admin/muddakir/absence");
  await expect(page.getByText("أُعيدوا ولم يُحدَّد لهم موعد تعويضي: 1.")).toBeVisible();
  const open = page.getByTestId("suspended").first().getByRole("button", { name: "محادثة" });
  await expect(open.getByRole("img", { name: "رسائل لم تقرأها: 2" })).toHaveText("2");
  await fits(page);
  await shot(page, "chat-list");
  await open.click();
  const chat = page.getByTestId("suspension-chat");
  await expect(chat.locator("[data-line]").first()).toContainText("كنت مريضاً ذلك اليوم");
  await expect(chat).toContainText("حافظ · مُدَّكِر · حضر 3 · اعتذر 1 · غاب 1");
  await expect(chat).toContainText("موقوف منذ 16 رجب · ينتظر القرار");
  await chat.getByRole("button", { name: "متى تستطيع الحضور؟" }).click();
  await expect(chat.getByRole("textbox")).toHaveValue("متى تستطيع الحضور؟");
  await chat.getByRole("textbox").fill("نحتاج توضيحاً أكثر. هل راجعت الطبيب؟");
  await chat.getByRole("button", { name: "إرسال" }).click();
  await expect(chat.locator("[data-line]")).toHaveCount(3);
  const box = page.getByTestId("chat-decision");
  await expect(box.getByRole("link", { name: "فصله" })).toHaveAttribute("href", "/admin/muddakir/expel?hafiz=h1");
  await box.getByRole("button", { name: "إبقاؤه موقوفاً" }).click();
  await expect(chat.locator("[data-line]").nth(3)).toContainText("قررت الإدارة إبقاء الإيقاف");
  await fits(page);
  await shot(page, "chat-admin");
  expect(server.sent).toEqual([{ id: "s1", text: "نحتاج توضيحاً أكثر. هل راجعت الطبيب؟" }, { id: "s1", action: "keep" }]);
  await box.getByRole("button", { name: "إعادته" }).click();
  const modal = page.getByRole("dialog");
  await modal.getByRole("button", { name: "إعادته" }).click();
  await expect(modal.getByLabel("المسمّع")).toHaveValue("l1");
  await shot(page, "chat-date");
  await modal.getByLabel("موعد اليوم التعويضيّ").fill("2099-01-02");
  await modal.getByRole("button", { name: "حفظ الموعد" }).click();
  await expect(modal).toHaveCount(0);
  expect(actions).toEqual([{ action: "restore", id: "s1", reason: "" }, { action: "schedule", id: "s1", date: "2099-01-02", listenerId: "l1" }]);
  await expect(chat).toContainText("انتهت المحادثة بعد القرار، وهي للقراءة.");
  await expect(chat.getByRole("textbox")).toHaveCount(0);
  await expect(box).toHaveCount(0);
});

/** المحادثات الأربع كما في التصميم المعتمد. */
const FOUR = (now: number) => {
  const row = (id: string, name: string, state: string, minutes: number | null, from: string, by: string | null, body: string, fresh = 0) => ({
    id, studentId: `h-${id}`, name, at: "2026-12-25T15:00:00.000Z", hasExcuse: false, excuse: null, apology: minutes === null ? body : null, messages: 1, fresh, summary: SUM,
    chat: { state, last: minutes === null ? null : { at: new Date(now - minutes * 60_000).toISOString(), kind: "MESSAGE", from, mine: from === "ADMIN" && !by, by, body } },
  });
  return [
    row("c1", "حافظ تجريبي أول", "WAITING", 5, "HAFIZ", null, "كنت مريضاً، وأستطيع الحضور الجمعة", 2), row("c2", "حافظ تجريبي ثانٍ", "NEW", null, "", null, "عندي ظرف ما أستطيع الحضور"),
    row("c3", "حافظ تجريبي ثالث", "UNREAD", 60, "ADMIN", null, "متى تستطيع الحضور؟"), row("c4", "حافظ تجريبي رابع", "READ", 60 * 24, "ADMIN", "إداريّ تجريبي", "اكتب عذرك بالتفصيل"),
  ];
};
for (const locale of ["ar", "en", "ru"]) test(`حالات المحادثات (${locale}): الألوان والتصفية والمزيد`, async ({ page }) => {
  await admin(page, true, locale);
  await page.route("**/api/muddakir/quran-day/absence", (r) => r.fulfill({ json: { ...VIEW(true), owed: [], apologies: [], decided: [], suspended: FOUR(Date.now()) } }));
  await page.reload();
  const cards = page.getByTestId("suspended"), filters = page.getByTestId("chat-filters").getByRole("button");
  await expect(cards).toHaveCount(4);
  expect(await cards.evaluateAll((l) => l.map((x) => (x as HTMLElement).dataset.state))).toEqual(["WAITING", "NEW", "UNREAD", "READ"]);
  expect(new Set(await cards.evaluateAll((l) => l.map((x) => getComputedStyle(x).borderInlineStartColor))).size).toBe(4);
  await fits(page);
  await shot(page, `status-${locale}`);
  for (const [i, count] of [[1, 1], [2, 2], [3, 1], [0, 4]] as const) { await filters.nth(i).click(); await expect(cards).toHaveCount(count); await expect(filters.nth(i)).toHaveAttribute("aria-pressed", "true"); }
  await cards.nth(3).getByRole("button").last().click();
  await expect(cards.nth(3).getByRole("link")).toHaveAttribute("href", "/admin/muddakir/expel?hafiz=h-c4");
  await expect(cards.nth(3).getByRole("button")).toHaveCount(5);
  await fits(page);
  for (const b of await page.locator('[data-testid="suspended"] button, [data-testid="suspended"] a, [data-testid="chat-filters"] button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await shot(page, `status-more-${locale}`);
  if (locale !== "ar") return;
  await expect(cards.nth(0)).toContainText("قبل 5 دقائق");
  await expect(cards.nth(0)).toContainText("هو: كنت مريضاً");
  await expect(cards.nth(1)).toContainText("—");
  await expect(cards.nth(2)).toContainText("أنت: متى تستطيع الحضور؟");
  await expect(cards.nth(3)).toContainText("إداريّ تجريبي: اكتب عذرك بالتفصيل");
});

test("تتحدّث الحالات وحدها كلّ 30 ثانية وعند الرجوع من المحادثة، وموضع التمرير باقٍ، واسم المرسل في المحادثة", async ({ page }) => {
  await page.clock.install();
  await setup(page, { roles: ["SUPER_ADMIN"] });
  await chatServer(page, true, [EXCUSE, { ...REPLY, fresh: false, by: "إداريّ تجريبي" }]);
  let rows = FOUR(Date.now()), calls = 0;
  await page.route("**/api/muddakir/quran-day/absence", (r) => { calls++; return r.fulfill({ json: { ...VIEW(true), suspended: rows } }); });
  await page.goto("/admin/muddakir/absence");
  const cards = page.getByTestId("suspended");
  await expect(cards).toHaveCount(4);
  await page.evaluate(() => window.scrollTo(0, 420));
  const top = () => page.evaluate(() => Math.round(window.scrollY)), at = await top();
  expect(at).toBeGreaterThan(300);
  rows = rows.map((x) => x.id === "c3" ? { ...x, chat: { ...x.chat, state: "READ" } } : x);
  await page.clock.runFor(30_500);
  await expect(cards.nth(2)).toContainText("قرأ رسالتك، ولم يرد");
  expect(await top()).toBe(at);
  await cards.nth(2).getByRole("button", { name: "محادثة" }).click();
  const chat = page.getByTestId("suspension-chat");
  await expect(chat.locator("[data-line]").nth(1)).toContainText("إداريّ تجريبي");
  const before = calls;
  rows = rows.map((x) => x.id === "c3" ? { ...x, chat: { state: "UNREAD", last: { ...x.chat.last!, body: "رسالة أخيرة" } } } : x);
  await chat.getByRole("button", { name: "رجوع" }).click();
  await expect(chat).toHaveCount(0);
  await expect(cards.nth(2)).toContainText("رسالة أخيرة");
  expect(calls).toBeGreaterThan(before);
  expect(await top()).toBe(at);
});

test("تنبيه الرسالة الجديدة في غير صفحتها، ولا زرّ محادثةٍ لمدير البرنامج", async ({ page }) => {
  await setup(page, { roles: ["SUPER_ADMIN"] });
  await chatServer(page, true);
  await page.goto("/admin/muddakir/expel");
  await expect(page.getByTestId("chat-alert")).toHaveText("رسائل جديدة من الموقوفين: 2");
  await expect(page.getByTestId("chat-alert")).toHaveAttribute("href", "/admin/muddakir/absence");
  await fits(page);
  await admin(page, false);
  await expect(page.getByTestId("suspended")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "محادثة" })).toHaveCount(0);
  await expect(page.getByTestId("chat-alert")).toHaveCount(0);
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
  await expect(box).toContainText("عليك موعدٌ تعويضيّ في برنامج الحصاد");
  await box.getByRole("button", { name: "الاعتذار عن برنامج الحصاد القادم" }).click();
  await box.getByLabel("سبب الاعتذار").fill("سفر");
  await fits(page);
  await press(page, "إرسال");
  await expect(box.getByRole("status")).toHaveText("الاعتذار عن برنامج الحصاد: ينتظر");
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
  await expect(page.getByText("برنامج الحصاد", { exact: false })).toHaveCount(0);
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
    await hafiz(page, locale, [{ ...EXCUSE, mine: true, fresh: false }, REPLY]);
    const box = page.getByTestId("quran-day-suspended");
    await expect(box.getByRole("textbox")).toBeVisible();
    await expect(box.locator("[data-line]")).toHaveCount(2);
    expect((await box.innerText()).replace(REPLY.body!, "").replace(EXCUSE.body!, "")).not.toMatch(/[\u0600-\u06FF]/);
    await fits(page);
  });
}
