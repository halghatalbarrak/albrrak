/**
 * تاريخ الختمة المتوقّع: كاملٌ بالهجريّ والميلاديّ، وتحته ما لم يُحسب. وصفحة «الإجازات السنوية». بيانات وهميّة.
 */
import { test, expect, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});

async function open(page: Page, url: string, roles: string[], locale = "ar") {
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key);
    };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", roles, muddakirStaff: [], student: roles.includes("STUDENT") ? { id: "s1", state: "IN_MARAQI" } : null } }));
  await page.goto(url);
}
const khatm = (holidaysThrough: string | null) => ({ kind: "DATE", date: "2028-05-24", remainingUnits: 300, previousDate: null, donePct: 40, holidaysThrough });
const student = async (page: Page, k: object, locale = "ar") => {
  await page.route("**/api/me/session", (r) => r.fulfill({ json: { hasStudent: true, program: "MARAQI", state: "IN_MARAQI", started: true, positionLabel: null, raasikhCount: null, today: null, weekly: null, suggestions: null, target: null } }));
  await page.route("**/api/me/forecast", (r) => r.fulfill({ json: { hasPace: false, pacePerDay: null, hizbDoneDate: null, note: "", khatm: k } }));
  await page.route("**/api/khatm?ids=me", (r) => r.fulfill({ json: { me: k } }));
  await open(page, "/me", ["STUDENT"], locale);
  return page.getByTestId("khatm-card");
};

test("التاريخ كامل بالهجريّ والميلاديّ، وبلا إجازات يُكتب أنّها لم تُحسب", async ({ page }) => {
  const date = await student(page, khatm(null));
  await expect(date).toContainText("الأربعاء 29 ذو الحجة 1449هـ", { timeout: 10_000 });
  await expect(date).toContainText("24 مايو 2028م");
  await expect(date).toContainText("لم تُحسب الإجازات السنوية");
});
test("ختمةٌ بعد آخر إجازةٍ مُدخلة: يُذكر إلى متى حُسبت", async ({ page }) => {
  const date = await student(page, khatm("2027-08-20"));
  await expect(date).toContainText("حُسبت الإجازات المُدخلة حتى", { timeout: 10_000 });
  await expect(date).not.toContainText("لم تُحسب");
});
test("لا تكفي البيانات: يُكتب ذلك بلا تاريخ", async ({ page }) => {
  await expect(await student(page, { kind: "INSUFFICIENT_DATA", donePct: 5 })).toContainText("لم يُحدَّد بعد: سجله أقل من 10 أيام", { timeout: 10_000 });
});

for (const [locale, title, noDates] of [["ar", "الإجازات السنوية", "لم تُدخل إجازات بعد."], ["en", "Annual holidays", "No holidays entered yet."], ["ru", "Ежегодные каникулы", "Каникулы ещё не внесены."]]) {
  test(`صفحة الإجازات (${locale}): تبدأ فارغة، ثمّ إضافةٌ وتعديلٌ وحذف، بلا تمريرٍ أفقيّ`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 760 });
    let rows: Record<string, unknown>[] = [];
    await page.route("**/api/admin/holidays", (r) => {
      const m = r.request().method(), b = m === "GET" ? null : r.request().postDataJSON();
      if (m === "POST") rows = [{ ...b, id: "h1" }];
      if (m === "PATCH") rows = rows.map((x) => (x.id === b.id ? b : x));
      if (m === "DELETE") rows = [];
      return r.fulfill({ json: m === "GET" ? { holidays: rows } : { id: "h1" } });
    });
    await open(page, "/admin/holidays", ["CIRCLE_MANAGER"], locale);
    await expect(page.getByText(title).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(noDates)).toBeVisible();
    const form = page.getByTestId("holiday-form"), row = page.getByTestId("holiday-row");
    const fillDates = async (from: string, to: string) => { await form.locator("input[type=date]").nth(0).fill(from); await form.locator("input[type=date]").nth(1).fill(to); };
    await form.locator("input[type=text]").fill("Test-1");
    await fillDates("2027-01-03", "2027-01-14");
    await form.locator("button[type=submit]").click();
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Test-1");
    await expect(row).toContainText(locale === "ar" ? "14 يناير 2027م" : "2027");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await row.getByRole("button").nth(0).click();
    await form.locator("input[type=text]").fill("Test-2");
    await form.locator("button[type=submit]").click();
    await expect(row).toContainText("Test-2");
    await row.getByRole("button").nth(1).click();
    await expect(row).toHaveCount(1); // الضغطة الأولى تطلب التأكيد فقط
    await row.getByRole("button").nth(1).click();
    await expect(row).toHaveCount(0);
  });
}
