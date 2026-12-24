/**
 * ج-١٧ب — إضافة حافظ من شاشة مدير مُدّكِر.
 * الاختبارات:
 * 1. مدير مُدّكِر يفتح صفحة الإضافة → يرى النموذج.
 * 2. ملء نموذج حافظ قديم (مرحلة ٢) → معاينة → حفظ → رسالة النجاح.
 * 3. أدمن يحذف TEACHER → يُسجَّل (اختبار سابق تأكيداً، ليس من هذه الوحدة).
 */
import { test, expect, type Page } from "@playwright/test";

function makeSession(userId: string) {
  return JSON.stringify({
    access_token:
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
    refresh_token: "mock",
    expires_at: 9999999999,
    token_type: "bearer",
    user: { id: userId, email: "manager@test.com", role: "authenticated" },
  });
}

async function injectSession(page: Page, sessionJson: string) {
  await page.addInitScript((s: string) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, sessionJson);
}

const MANAGER_SESSION = makeSession("manager-add-hafiz-1");

async function setupManagerPage(page: Page) {
  await injectSession(page, MANAGER_SESSION);
  await page.route("**/api/me", (r) =>
    r.fulfill({
      json: {
        id: "manager-add-hafiz-1",
        name: "مدير التجربة",
        roles: [],
        muddakirStaff: ["MANAGER"],
        isMuddakirHafiz: false,
      },
    }),
  );
  await page.route("**/api/muddakir", (r) =>
    r.fulfill({
      json: {
        canManage: true,
        hafiz: [],
        supervisors: [
          { id: "sup-1", name: "مشرف الاختبار", load: 2, max: 4, full: false },
        ],
      },
    }),
  );
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
}

test("مدير مُدّكِر يرى نموذج الإضافة", async ({ page }) => {
  await setupManagerPage(page);
  await page.goto("/admin/muddakir/add-hafiz");
  await expect(page.getByRole("heading", { name: "إضافة حافظ" })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("input").first()).toBeVisible();
});

test("إضافة حافظ قديم (مرحلة ٢) → معاينة → نجاح", async ({ page }) => {
  await setupManagerPage(page);

  const capturedBodies: unknown[] = [];
  await page.route("**/api/muddakir/add-hafiz", async (r) => {
    if (r.request().method() === "POST") {
      capturedBodies.push(await r.request().postDataJSON());
      await r.fulfill({ json: { studentId: "student-new-1", userId: "user-new-1" } });
    } else {
      await r.continue();
    }
  });

  await page.goto("/admin/muddakir/add-hafiz");
  await expect(page.locator("input").first()).toBeVisible({ timeout: 15_000 });

  // ملء الاسم
  await page.locator("input").first().fill("أحمد الاختبار");

  // اختيار نوع «قديم»
  await page.getByText("قديم (حفظ من قبل)").click();

  // تحقّق ظهور حقل المرحلة
  await expect(page.getByText("مرحلة البداية")).toBeVisible();

  // اختيار المرحلة ٢
  const stageSelect = page.locator("select").filter({ hasText: "المرحلة" }).or(
    page.locator("select").nth(3)
  );
  // نجد الـselect بالترتيب: جنس → مشرف → مسار → اتجاه → مرحلة
  const selects = page.locator("select");
  await selects.nth(4).selectOption("2");

  // انقر معاينة
  await page.getByRole("button", { name: /معاينة/ }).click();
  await expect(page.getByText("معاينة البيانات")).toBeVisible();
  await expect(page.getByText("أحمد الاختبار")).toBeVisible();

  // حفظ
  await page.getByRole("button", { name: /حفظ الحافظ/ }).click();

  // رسالة النجاح
  await expect(page.getByText("أُضيف الحافظ بنجاح")).toBeVisible({ timeout: 10_000 });

  // تحقّق من الطلب المُرسَل
  expect(capturedBodies).toHaveLength(1);
  const body = capturedBodies[0] as { name: string; isLegacy: boolean; stage: number };
  expect(body.name).toBe("أحمد الاختبار");
  expect(body.isLegacy).toBe(true);
  expect(body.stage).toBe(2);
  expect(capturedBodies[0]).toMatchObject({ fromNas: false });
});

test("«من الناس»: يبدأ من السادسة، ويظهر في المعاينة ويُرسل", async ({ page }) => {
  await setupManagerPage(page);
  const sent: unknown[] = [];
  await page.route("**/api/muddakir/add-hafiz", async (r) => {
    sent.push(r.request().postDataJSON());
    await r.fulfill({ json: { studentId: "student-new-2" } });
  });
  await page.goto("/admin/muddakir/add-hafiz");
  await page.locator("input").first().fill("حافظ تجريبي");
  await page.getByLabel("اتجاه الحفظ").selectOption({ label: "من الناس" });
  await page.getByText("قديم (حفظ من قبل)").click();
  await expect(page.locator("select").nth(4)).toHaveValue("6");
  await page.getByRole("button", { name: /معاينة/ }).click();
  await expect(page.getByRole("row", { name: "اتجاه الحفظ من الناس" })).toBeVisible();
  await page.getByRole("button", { name: /حفظ الحافظ/ }).click();
  await expect(page.getByText("أُضيف الحافظ بنجاح")).toBeVisible();
  expect(sent).toMatchObject([{ fromNas: true, stage: 6, isLegacy: true }]);
});

test("زرّ «إضافة حافظ» ظاهرٌ في صفحة مدير مُدّكِر الرئيسيّة", async ({ page }) => {
  await setupManagerPage(page);
  await page.route("**/api/muddakir/today**", (r) => r.fulfill({ json: {} }));
  await page.goto("/admin/muddakir");
  // تبويب «إضافة حافظ» أو رابط في القائمة
  await expect(
    page.getByRole("link", { name: "إضافة حافظ" }).or(page.getByText("إضافة حافظ")).first()
  ).toBeVisible({ timeout: 15_000 });
});
