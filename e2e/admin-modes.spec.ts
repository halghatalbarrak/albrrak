/**
 * E2E — مفتاح «الحلقات/المدكر»: ثابتٌ في كلّ شاشة، ويُحفظ، ولكلّ وضعٍ صفحاته. كلّ الطلبات مُزوَّرة.
 */
import { test, expect, type Page } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });
const hafiz = (i: number, x: object = {}) => ({ studentId: `h${i}`, name: `حافظ تجريبي ${i}`, stage: 1, phase: "MEMORIZE", supervisorName: "مشرف تجريبي", today: "open", missed: 0, unrecorded: 0, ...x });
const OVERVIEW = {
  today: "2026-12-20", pendingRequests: 2,
  hafiz: [hafiz(1, { today: "done" }), hafiz(2, { missed: 3, unrecorded: 2 }), hafiz(3, { today: "excused", supervisorName: null }), hafiz(4, { phase: "TATHBIT" })],
  supervisors: [{ id: "s1", name: "مشرف تجريبي", load: 3, max: 4, full: false }],
};
const student = (id: string, name: string, x: object) => ({ id, name, age: 20, state: "IN_MARAQI", gender: "MALE", circle: null, guardian: null, pendingPlacementId: null, enrollmentId: `e${id}`, suspendedAt: null, program: "MARAQI", lacksGuardian: false, needsPlacement: false, ...x });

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
  await page.route("**/api/admin/circles", (r) => r.fulfill({ json: { circles: [] } }));
  await page.route("**/api/admin/students", (r) => r.fulfill({ json: { students: [
    student("a", "طالب حلقة", { circle: "حلقة تجريبية" }), student("b", "حافظ بلا حلقة", { program: "MUDDAKIR" }), student("c", "حافظ له حلقة", { program: "MUDDAKIR", circle: "حلقة تجريبية" }),
  ] } }));
}
const modes = (page: Page) => page.getByTestId("mode-switch").getByRole("link");

test("المفتاح يبدّل الوضع، ويُحفظ آخر اختيارٍ للدخول التالي", async ({ page }) => {
  await login(page, ["SUPER_ADMIN"]);
  await page.goto("/admin");
  await expect(modes(page)).toHaveText(["الحلقات", "المدكر"], { timeout: 10_000 });
  await expect(modes(page).first()).toHaveAttribute("aria-current", "true");
  await expect(page.locator(".appshell-aside")).not.toContainText("مُدَّكِر");

  await modes(page).nth(1).click();
  await expect(page).toHaveURL(/\/admin\/muddakir\/overview$/);
  await expect(modes(page).nth(1)).toHaveAttribute("aria-current", "true");
  await expect(page.locator(".appshell-aside")).not.toContainText("التشغيل");

  await page.goto("/");
  await expect(page).toHaveURL(/\/admin\/muddakir\/overview$/, { timeout: 10_000 });
});

test("«المدكر»: من أتمّ ومن لم يُتمّ، والمتأخّرون، والحفّاظ، والمشرفون", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await login(page, [], ["MANAGER"]);
  await page.goto("/admin/muddakir/overview");
  await expect(page.getByTestId("ward-today")).toContainText("أتمّ ١ من ٤", { timeout: 10_000 });
  await expect(page.getByTestId("ward-done")).toContainText("حافظ تجريبي 1");
  await expect(page.getByTestId("ward-open")).toContainText("حافظ تجريبي 2");
  await expect(page.getByTestId("ward-excused")).toContainText("حافظ تجريبي 3");
  await expect(page.getByTestId("late")).toContainText("٣ من ٧ أيّام");
  await expect(page.getByTestId("supervisors")).toContainText("٣ من ٤");
  await expect(page.getByTestId("hafiz-row")).toHaveCount(4);
  await page.getByRole("searchbox").fill("تجريبي 4");
  await expect(page.getByTestId("hafiz-row")).toHaveCount(1);
  await expect(page.getByTestId("mode-switch")).toHaveCount(0); // جانبٌ واحد: بلا مفتاح
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("المفتاح يبقى ظاهراً عند التمرير على الجوّال", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 500 });
  await login(page, ["CIRCLE_MANAGER"]);
  await page.goto("/admin/muddakir/overview");
  await expect(page.getByTestId("hafiz-row").last()).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await expect(page.getByTestId("mode-switch")).toBeInViewport({ ratio: 1 });
  expect((await modes(page).first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("الطلاب: كلّ وضعٍ بمن فيه، ومن له الاثنان يظهر فيهما", async ({ page }) => {
  await login(page, ["SUPER_ADMIN"]);
  await page.goto("/admin/students");
  const rows = page.getByTestId("student-row");
  await expect(rows).toHaveCount(2, { timeout: 10_000 });
  await expect(rows.filter({ hasText: "حافظ بلا حلقة" })).toHaveCount(0);
  await expect(page.getByTestId("open-add-student")).toBeVisible();

  await page.evaluate(() => localStorage.setItem("albrrak.mode", "muddakir"));
  await page.goto("/admin/students");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("بيانات الحفّاظ (٢)", { timeout: 10_000 });
  await expect(rows.filter({ hasText: "طالب حلقة" })).toHaveCount(0);
});

for (const [roles, staff, url] of [[["TEACHER"], [], "/admin/unified"], [[], ["ADMIN"], "/admin/muddakir/overview"]] as const)
  test(`جانبٌ واحد يدخل عليه مباشرةً بلا مفتاح: ${url}`, async ({ page }) => {
    await login(page, [...roles], [...staff]);
    await page.goto("/");
    await expect(page).toHaveURL(new RegExp(`${url}$`), { timeout: 10_000 });
    await expect(page.locator(".appshell-header")).toBeVisible();
    await expect(page.getByTestId("mode-switch")).toHaveCount(0);
  });

for (const [locale, names] of [["en", ["Circles", "Al-Muddakir"]], ["ru", ["Кружки", "Аль-Муддакир"]]] as const)
  test(`${locale} على ٣٦٠: المفتاح بلغته بلا تمريرٍ أفقيّ ولا مفتاحٍ مكشوف`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await login(page, ["SUPER_ADMIN"], [], locale);
    await page.goto("/admin/muddakir/overview");
    await expect(modes(page)).toHaveText([...names], { timeout: 10_000 });
    await expect(page.getByTestId("hafiz-row")).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    expect((await page.locator("main").innerText()).replace(/تجريبي|حافظ|مشرف/g, "")).not.toMatch(/[\u0600-\u06FF]/);
  });
