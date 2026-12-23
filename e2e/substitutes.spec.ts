/**
 * توكيل معلّم بديل: الصفحة، والإشعار، والشاشة الموحّدة بالإنابة، وعلامة جدول الرفع. بيانات وهميّة.
 */
import { test, expect, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const ROW = {
  id: "s1", circleName: "حلقة تجريبية أ", teacherName: "معلّم تجريبي أ", substituteName: "معلّم تجريبي ب", createdByName: "مدير تجريبي",
  startsOn: "2027-01-03", endsOn: "2027-01-07", state: "active", seen: false,
};

async function open(page: Page, url: string, locale = "ar") {
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key);
    };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "معلّم تجريبي ب", userId: "t2", roles: ["TEACHER"], muddakirStaff: [] } }));
  await page.goto(url);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const [locale, title, active] of [["ar", "توكيل معلّم بديل", "سارٍ"], ["en", "Substitute teacher", "Active"], ["ru", "Замещающий учитель", "Действует"]]) {
  test(`الصفحة (${locale}): توكيلٌ ثمّ إلغاءٌ بتأكيد، بلا تمريرٍ أفقيّ على ٣٦٠px`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 760 });
    let given: (typeof ROW)[] = [];
    let sent: unknown = null;
    await page.route("**/api/circle-substitutes", (r) => {
      const m = r.request().method();
      if (m === "POST") { sent = r.request().postDataJSON(); given = [ROW]; }
      if (m === "DELETE") given = [{ ...ROW, state: "cancelled" }];
      return r.fulfill({ json: m === "GET" ? {
        circles: [{ id: "c1", nameAr: "حلقة تجريبية أ", teacherIds: ["t1"] }],
        teachers: [{ id: "t1", name: "معلّم تجريبي أ", circles: ["حلقة تجريبية أ"] }, { id: "t3", name: "معلّم تجريبي ج", circles: ["حلقة تجريبية طويلة الاسم جدّاً ج"] }],
        given, received: [],
      } : { id: "s1" } });
    });
    await open(page, "/admin/substitutes", locale);
    const form = page.getByTestId("substitute-form"), row = page.getByTestId("substitute-row");
    await expect(page.getByText(title).first()).toBeVisible({ timeout: 10_000 });
    await expect(form.locator("select").nth(1).locator("option")).toHaveCount(2); // بلا معلّم الحلقة نفسها
    await form.locator("select").nth(1).selectOption("t3");
    await form.locator("input[type=date]").nth(0).fill("2099-01-04");
    await form.locator("input[type=date]").nth(1).fill("2099-01-08");
    await form.locator("button[type=submit]").click();
    await expect(row).toContainText(active);
    expect(sent).toEqual({ circleId: "c1", substituteId: "t3", startsOn: "2099-01-04", endsOn: "2099-01-08" });
    expect(await overflow(page)).toBe(0);
    await row.getByRole("button").click();
    await expect(row).toContainText(active); // الضغطة الأولى تطلب التأكيد فقط
    await row.getByRole("button").click();
    await expect(row).not.toContainText(active);
    await expect(row.getByRole("button")).toHaveCount(0);
  });
}

test("الموحّدة بالإنابة: إشعارٌ ومدّةٌ وعلامة، وبلا ما ليس للبديل", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  let seen = 0;
  await page.route("**/api/circle-substitutes**", (r) => {
    if (r.request().method() === "PATCH") seen++;
    return r.fulfill({ json: { notices: [ROW] } });
  });
  await page.route("**/api/attendance/circles", (r) => r.fulfill({ json: { circles: [{ id: "c1", nameAr: "حلقة تجريبية أ", substitute: { startsOn: ROW.startsOn, endsOn: ROW.endsOn, teacherName: ROW.teacherName } }] } }));
  await page.route("**/api/economy/grant", (r) => r.fulfill({ json: { items: [{ id: "i1", nameAr: "بند تجريبي", value: 5 }] } }));
  await page.route("**/api/circles/c1/unified**", (r) => r.fulfill({ json: {
    students: [], dayLock: { state: "OPEN", locked: false, date: "2027-01-04", circleId: "c1", graceDays: 1 }, pointValues: {}, upload: null,
  } }));
  await open(page, "/admin/unified");
  const notice = page.getByTestId("substitute-notice");
  await expect(notice).toContainText("وُكِّلت على «حلقة تجريبية أ» عن معلّم تجريبي أ", { timeout: 10_000 });
  await expect(page.getByTestId("substitute-bar")).toContainText("٢٥ رجب (٣ يناير)");
  await expect(page.getByRole("button", { name: /حلقة تجريبية أ · بالإنابة/ })).toBeVisible();
  await expect(page.getByTestId("circle-summary")).toBeVisible();
  await expect(page.getByTestId("add-student-btn")).toHaveCount(0);
  await expect(page.getByTestId("more-tools")).toHaveCount(0);
  expect(await overflow(page)).toBe(0);
  await notice.getByRole("button").click();
  await expect(notice).toHaveCount(0);
  await expect.poll(() => seen).toBe(1);
});
