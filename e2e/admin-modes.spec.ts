/**
 * E2E — مفتاح «الحلقات/مُدَّكِر»: ثابتٌ في كلّ شاشة، ويُحفظ، ولكلّ وضعٍ صفحاته. كلّ الطلبات مُزوَّرة.
 */
import { test, expect, type Page } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });
const SUPERVISOR = { id: "s1", name: "مشرف تجريبي", load: 3, max: 4, full: false };
const hafiz = (i: number, today = "open") => ({ studentId: `h${i}`, name: `حافظ تجريبي ${i}`, today });
const follow = (i: number, x: object = {}) => ({ studentId: `h${i}`, name: `حافظ تجريبي ${i}`, supervisorName: "مشرف تجريبي", missed: 3, unrecorded: 2, excuses: null, phone: "966500000001", ...x });
const OVERVIEW = {
  today: "2026-12-22", pendingRequests: 2,
  hafiz: [hafiz(1, "done"), hafiz(2), hafiz(3, "excused"), hafiz(4)],
  unassigned: [{ studentId: "h3", userId: "u3", name: "حافظ تجريبي 3" }, { studentId: "h4", userId: "u4", name: "حافظ تجريبي 4" }],
  supervisors: [SUPERVISOR],
  week: [["20", 3], ["21", 2], ["22", 1], ["23", null], ["24", null], ["25", null], ["26", null]].map(([d, done]) => ({ date: `2026-12-${d}`, done })), lastWeek: 4,
  follow: [follow(2), follow(4, { missed: 7, unrecorded: 7, supervisorName: null, phone: null })],
  quranDay: { open: false, next: null },
};
const days = Array.from({ length: 75 }, (_, i) => ({ date: new Date(Date.UTC(2026, 9, 7 + i)).toISOString().slice(0, 10), status: ["COMPLETE", "COMPLETE", "MADE_UP", "COMPLETE", "SHORTFALL", "COMPLETE", "EXCUSED", "UNRECORDED"][i % 8] }));
const REPORT = {
  studentId: "h9", name: "حافظ تجريبي 9", enrolledOn: "2026-10-07", today: "2026-12-20", stage: 2, track: 1, phase: "MEMORIZE", fromNas: false, mode: "ACTIVE", deliveryMode: "IN_PERSON",
  days, regularity: { done: 48, total: 66 },
  pages: { prior: { count: 100, ranges: [[1, 100]] }, learned: { count: 3, byDay: [{ on: "2026-12-18", ranges: [[102, 103]] }, { on: "2026-12-10", ranges: [[101, 101]] }] }, ribat: 3, heard: 1, review: 99, weak: 2, repErrors: 7, next: 104 },
  ward: null, errors: { open: [{ page: 101, line: 4, source: "SUPERVISOR", on: "2026-12-11" }], resolved: 5 },
  recitations: [{ id: "r1", on: "2026-11-20", kind: "STAGE", stage: 1, passed: true, examiner: "مختبِر تجريبي" }, { id: "r0", on: null, kind: "STAGE", stage: 6, passed: true, examiner: null }],
  weeks: [{ from: "2026-12-10", heard: 4, confirmed: true }], supervisors: [{ name: "مشرف تجريبي", from: "2026-10-07", to: null }],
};
const student = (id: string, name: string, x: object) => ({ id, name, age: 20, state: "IN_MARAQI", gender: "MALE", circle: null, guardian: null, pendingPlacementId: null, enrollmentId: `e${id}`, suspendedAt: null, program: "MARAQI", lacksGuardian: false, needsPlacement: false, supervisor: null, ...x });

async function login(page: Page, roles: string[], muddakirStaff: string[] = [], locale = "ar") {
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name: "مدير تجريبي", roles, muddakirStaff, student: null } }));
  await page.route("**/api/muddakir/overview", (r) => r.fulfill({ json: OVERVIEW }));
  await page.route("**/api/muddakir/hafiz/*/report", (r) => r.fulfill({ json: REPORT }));
  await page.route("**/api/admin/circles", (r) => r.fulfill({ json: { circles: [] } }));
  await page.route("**/api/admin/students?mode=*", (r) => r.fulfill({ json: { students: r.request().url().endsWith("=muddakir")
    ? [student("b", "حافظ أول", { program: "MUDDAKIR" }), student("c", "حافظ ثان", { program: "MUDDAKIR", supervisor: "مشرف تجريبي" })]
    : [student("a", "طالب حلقة", { circle: "حلقة تجريبية" })] } }));
}
const modes = (page: Page) => page.getByTestId("mode-switch").getByRole("link");

test("المفتاح يبدّل الوضع، ويُحفظ آخر اختيارٍ للدخول التالي", async ({ page }) => {
  await login(page, ["SUPER_ADMIN"]);
  await page.goto("/admin");
  await expect(modes(page)).toHaveText(["الحلقات", "مُدَّكِر"], { timeout: 10_000 });
  await expect(modes(page).first()).toHaveAttribute("aria-current", "true");
  await expect(page.locator(".appshell-aside")).not.toContainText("مُدَّكِر");

  await modes(page).nth(1).click();
  await expect(page).toHaveURL(/\/admin\/muddakir\/overview$/);
  await expect(modes(page).nth(1)).toHaveAttribute("aria-current", "true");
  await expect(page.locator(".appshell-aside")).not.toContainText("التشغيل");

  await page.goto("/");
  await expect(page).toHaveURL(/\/admin\/muddakir\/overview$/, { timeout: 10_000 });
});

const overview = (page: Page, x: object) => page.route("**/api/muddakir/overview", (r) => r.fulfill({ json: { ...OVERVIEW, ...x } }));

test("«نظرة عامّة»: القرار أوّلاً، فورد اليوم بأسمائه عند الطلب، فالأسبوع، فالمتابعة، فاليوم القرآنيّ", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await login(page, [], ["MANAGER"]);
  await page.goto("/admin/muddakir/overview");
  await expect(page.getByTestId("ward-today").getByRole("img")).toHaveAttribute("aria-label", "أتمّ 1 من 4", { timeout: 10_000 });
  await expect(page.getByTestId("count-open")).toContainText("2");
  await expect(page.getByTestId("ward-done")).toHaveCount(0);
  await page.getByRole("button", { name: "عرض الأسماء" }).click();
  await expect(page.getByTestId("ward-done")).toContainText("حافظ تجريبي 1");
  await expect(page.getByTestId("ward-excused")).toContainText("حافظ تجريبي 3");
  await expect(page.getByTestId("week-diff")).toContainText("أكثر من الأسبوع الماضي بـ 2");
  await expect(page.getByTestId("week").getByRole("listitem")).toHaveCount(7);
  await expect(page.getByTestId("follow-row").first()).toContainText("لم يُتمّ ورده 3 من 7 أيّام، 2 منها بلا تسجيل");
  await expect(page.getByTestId("follow-row").last()).toContainText("لم يسجّل شيئاً منذ 7 أيّام");
  await expect(page.getByTestId("follow-row").last()).toContainText("لا رقم جوال");
  expect(await page.locator("main section[data-testid]:not([data-testid=section-hero])").evaluateAll((x) => x.map((e) => (e as HTMLElement).dataset.testid))).toEqual(["alerts", "ward-today", "week", "follow", "quran-day"]);
  await expect(page.getByTestId("mode-switch")).toHaveCount(0); // جانبٌ واحد: بلا مفتاح
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/overview-names.png`, fullPage: true });
});

test("التنبيه: بلا مشرفين «عيّن المشرفين»، ومعهم «وزّعهم» بمقترحٍ يُؤكَّد، وبلا حاجةٍ لا يظهر", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, [], ["MANAGER"]);
  await overview(page, { supervisors: [], pendingRequests: 0, unassigned: OVERVIEW.hafiz.map((h) => ({ ...h, userId: h.studentId })), follow: OVERVIEW.follow.map((f) => ({ ...f, supervisorName: null })) });
  await page.goto("/admin/muddakir/overview");
  await expect(page.getByTestId("alerts")).toContainText("حفّاظ بلا مشرف: 4", { timeout: 10_000 });
  await expect(page.getByRole("link", { name: "عيّن المشرفين" })).toHaveAttribute("href", "/admin/muddakir/supervisors");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/overview-none.png`, fullPage: true });

  await overview(page, { pendingRequests: 0 });
  const sent: object[] = [];
  await page.route("**/api/muddakir", (r) => { sent.push(r.request().postDataJSON() as object); return r.fulfill({ status: 201, json: { executed: true } }); });
  await page.reload();
  await page.getByRole("button", { name: "وزّعهم على المشرفين" }).click();
  await expect(page.getByTestId("spread")).toContainText("حافظ تجريبي 3"); // بقي مكانٌ واحد
  await expect(page.getByRole("dialog")).toContainText("لا مكان لهم عند المشرفين: 1");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/overview-spread.png` });
  await page.getByRole("button", { name: "وزّع 1" }).click();
  await expect(page.getByRole("status")).toContainText("وُزّع 1.");
  expect(sent).toEqual([{ action: "assign", studentId: "h3", supervisorId: "s1" }]);
  if (process.env.SHOTS) { await page.reload(); await expect(page.getByTestId("alerts")).toBeVisible(); await page.screenshot({ path: `${process.env.SHOTS}/overview-with.png`, fullPage: true }); }

  await overview(page, { pendingRequests: 0, unassigned: [] });
  await page.reload();
  await expect(page.getByTestId("ward-today")).toBeVisible();
  await expect(page.getByTestId("alerts")).toHaveCount(0);
});

test("المتابعة: أوّل 5 ثمّ الكلّ، و«راسله» يفتح واتساب الحافظ؛ وموعد اليوم القرآنيّ يُحفظ", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, [], ["MANAGER"]);
  await overview(page, { follow: Array.from({ length: 8 }, (_, i) => follow(i)) });
  await page.goto("/admin/muddakir/overview");
  const rows = page.getByTestId("follow-row");
  await expect(rows).toHaveCount(5, { timeout: 10_000 });
  await page.getByRole("button", { name: "عرض الكلّ (8)" }).click();
  await expect(rows).toHaveCount(8);
  await rows.first().getByRole("button", { name: "راسله" }).click();
  await expect(page.getByRole("dialog").getByRole("textbox")).toHaveValue(/حافظ تجريبي 0.*مُدَّكِر/);
  await expect(page.getByRole("link", { name: "افتح واتساب" })).toHaveAttribute("href", /^https:\/\/wa\.me\/966500000001\?text=/);
  await page.getByRole("dialog").getByRole("button", { name: "إلغاء" }).click();

  const sent: object[] = [];
  await page.route("**/api/muddakir/admin", (r) => { sent.push(r.request().postDataJSON() as object); return r.fulfill({ json: { executed: true } }); });
  await page.getByRole("button", { name: "حدّد الموعد" }).click();
  await page.getByLabel("التاريخ").fill("2026-12-31");
  await overview(page, { quranDay: { open: false, next: "2026-12-31" } });
  await page.getByRole("button", { name: "حفظ" }).click();
  await expect(page.getByTestId("quran-day")).toContainText("31 ديسمبر");
  expect(sent).toEqual([{ action: "setting", key: "nextQuranDay", value: "2026-12-31" }]);
});

test("المفتاح يبقى ظاهراً عند التمرير على الجوّال", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 500 });
  await login(page, ["CIRCLE_MANAGER"]);
  await page.goto("/admin/muddakir/overview");
  await expect(page.getByTestId("quran-day")).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await expect(page.getByTestId("mode-switch")).toBeInViewport({ ratio: 1 });
  expect((await modes(page).first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("الطلاب: كلّ جانبٍ بمن فيه، والحافظ في «مُدَّكِر» وحده بمشرفه، ولا ذكر للحلقة", async ({ page }) => {
  await login(page, ["SUPER_ADMIN"]);
  await page.goto("/admin/students");
  const rows = page.getByTestId("student-row");
  await expect(rows).toHaveCount(1, { timeout: 10_000 });
  await expect(rows.filter({ hasText: "حافظ" })).toHaveCount(0);
  await expect(page.getByTestId("open-add-student")).toBeVisible();

  await page.goto("/admin/muddakir/students");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("بيانات الحفّاظ (2)", { timeout: 10_000 });
  await expect(rows.filter({ hasText: "طالب حلقة" })).toHaveCount(0);
  await expect(rows.filter({ hasText: "حافظ ثان" })).toContainText("مشرف تجريبي");
  await expect(rows.filter({ hasText: "حافظ أول" })).toContainText("بلا مشرف");
  await expect(page.locator("main")).not.toContainText("حلقة");
  await expect(page.getByTestId("chip-placement")).toHaveCount(0);
  await page.getByLabel("المشرف").selectOption({ label: "بلا مشرف" });
  await expect(rows).toHaveCount(1);
  await expect(page.locator(".appshell-aside")).not.toContainText("التسكين");
  if (process.env.SHOTS) for (const width of [360, 1280]) { await page.setViewportSize({ width, height: 800 }); await page.getByLabel("المشرف").selectOption(""); await page.screenshot({ path: `${process.env.SHOTS}/huffaz-data-${width}.png` }); }
});

for (const [roles, staff, url] of [[["TEACHER"], [], "/admin/unified"], [[], ["ADMIN"], "/admin/muddakir/overview"]] as const)
  test(`جانبٌ واحد يدخل عليه مباشرةً بلا مفتاح: ${url}`, async ({ page }) => {
    await login(page, [...roles], [...staff]);
    await page.goto("/");
    await expect(page).toHaveURL(new RegExp(`${url}$`), { timeout: 10_000 });
    await expect(page.locator(".appshell-header")).toBeVisible();
    await expect(page.getByTestId("mode-switch")).toHaveCount(0);
  });

for (const [locale, names] of [["en", ["Circles", "Muddakir"]], ["ru", ["Кружки", "Муддакир"]]] as const)
  test(`${locale} على 360: المفتاح بلغته بلا تمريرٍ أفقيّ ولا مفتاحٍ مكشوف`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await login(page, ["SUPER_ADMIN"], [], locale);
    await page.goto("/admin/muddakir/overview");
    await expect(modes(page)).toHaveText([...names], { timeout: 10_000 });
    await page.getByTestId("ward-today").getByRole("button").click();
    await expect(page.getByTestId("ward-open").getByRole("button")).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    expect((await page.locator("main").innerText()).replace(/تجريبي|حافظ|مشرف/g, "")).not.toMatch(/[\u0600-\u06FF]/);
  });

test("اسم الحافظ يفتح تقريره من أعلاه، والرجوع إلى المكان نفسه، والطباعة", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 500 });
  await login(page, ["SUPER_ADMIN"]);
  await page.addInitScript(() => { window.print = () => { document.title = "printed"; }; });
  await page.route("**/api/muddakir/overview", (r) => r.fulfill({ json: { ...OVERVIEW, follow: Array.from({ length: 12 }, (_, i) => follow(i)) } }));
  await page.goto("/admin/muddakir/overview");
  await page.getByRole("button", { name: "عرض الكلّ (12)" }).click({ timeout: 10_000 });
  const rows = page.getByTestId("follow-row");
  await expect(rows).toHaveCount(12);
  // ما ليس له شعارا تقريرٍ يحملهما عند الطباعة وحدها.
  await expect(page.getByTestId("print-logos")).toBeHidden();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByTestId("print-logos")).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await rows.nth(9).scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  await rows.nth(9).getByRole("button").first().click();

  const report = page.getByTestId("hafiz-report");
  await expect(report).toContainText("من التحاقه");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(report.getByTestId("prior")).toContainText("محفوظ سابق: ص 1–100");
  await expect(report).toContainText("معتمدةٌ سابقاً، بلا تاريخ");
  await expect(report.getByTestId("hafiz-days").getByRole("img")).toHaveCount(75);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  await page.getByRole("button", { name: "طباعة / PDF" }).click();
  await expect(page).toHaveTitle("printed");
  await page.emulateMedia({ media: "print" });
  await expect(report).toBeVisible();
  await expect(page.getByTestId("mode-switch")).toBeHidden();
  await expect(page.getByRole("button", { name: "رجوع" })).toBeHidden();
  // شعارا التقرير مرّةً واحدة، و«تعلّم» يمين البراك.
  await expect(page.getByTestId("print-logos")).toBeHidden();
  const logos = report.getByTestId("report-logos").getByRole("img");
  await expect(logos).toHaveCount(2);
  const [first, second] = [(await logos.first().boundingBox())!, (await logos.last().boundingBox())!];
  expect(await logos.first().getAttribute("alt")).toContain("تعلّم");
  expect(first.x).toBeGreaterThan(second.x + second.width);
  expect(Math.abs(first.height - second.height)).toBeLessThan(1);
  await page.emulateMedia({ media: "screen" });

  await page.getByRole("button", { name: "رجوع" }).click();
  await expect(rows).toHaveCount(12);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
});

for (const locale of ["en", "ru"])
  test(`تقرير الحافظ بلغة ${locale} على 360`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await login(page, [], ["ADMIN"], locale);
    await page.goto("/admin/muddakir/overview?hafiz=h1");
    await expect(page.getByTestId("hafiz-report")).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    expect((await page.getByTestId("hafiz-report").innerText()).replace(/تجريبي|حافظ|مشرف|مختبِر/g, "")).not.toMatch(/[\u0600-\u06FF]/);
  });
