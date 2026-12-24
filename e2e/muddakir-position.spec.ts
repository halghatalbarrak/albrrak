/** «تعديل موضع الحافظ» في صفحة المُدَّكِر: الاختيار والتأكيد، ولمدير البرنامج وحده. بيانات وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const face = (page: number, fromSurah: number, fromAyah: number, toSurah: number, toAyah: number) => ({ page, fromSurah, fromAyah, toSurah, toAyah });
const POSITION = {
  page: 24, fromNas: false, passedStages: [], last: { from: 1, to: 24, at: "2026-05-10T09:00:00.000Z", by: "مدير تجريبي" },
  faces: [face(20, 2, 127, 2, 134), face(24, 2, 154, 2, 163), face(249, 13, 1, 13, 5), face(250, 13, 6, 13, 13), face(420, 33, 16, 33, 22)],
  stages: [[1, 1, 101], [2, 102, 201], [3, 202, 301], [4, 302, 401], [5, 402, 502], [6, 503, 604]].map(([stage, startPage, endPage]) => ({ stage, startJuz: stage * 5 - 4, endJuz: stage * 5, startPage, endPage })),
};
const HAFIZ = { studentId: "h1", name: "حافظ تجريبي", stage: 1, supervisorId: null, supervisorName: null, deliveryMode: "IN_PERSON", track: 1, mode: "ACTIVE", tilawaEnabled: false };

async function open(page: Page, canManage = true): Promise<object[]> {
  const sent: object[] = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", roles: [], muddakirStaff: [canManage ? "MANAGER" : "SUPERVISOR"] } }));
  await page.route("**/api/muddakir", (r) => r.fulfill({ json: { canManage, hafiz: [HAFIZ], supervisors: [] } }));
  await page.route("**/api/muddakir/position**", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: POSITION });
    sent.push(r.request().postDataJSON() as object);
    return r.fulfill({ json: { from: 24, to: 250, stage: 3, certified: [] } });
  });
  await page.goto("/admin/muddakir");
  await expect(page.getByText("حافظ تجريبي").first()).toBeVisible({ timeout: 15_000 });
  return sent;
}

test("التقدّم: السورة والآية تظهران، والتأكيد يعرض القديم والجديد، والاعتماد غير مفعّل", async ({ page }) => {
  const sent = await open(page);
  await page.getByRole("button", { name: "تعديل موضع الحافظ" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("البقرة ١٥٤ – ١٦٣");
  await expect(dialog).toContainText("مدير تجريبي");
  await expect(dialog.getByRole("button", { name: "التالي" })).toBeDisabled(); // لم يتغيّر شيء
  await dialog.getByLabel("الوجه الذي سيبدأ منه").fill("٦٠٥");
  await expect(dialog).toContainText("اكتب رقماً من ١ إلى ٦٠٤.");
  await dialog.getByLabel("أو اختر سورة").selectOption("13");
  await expect(page.getByTestId("position-new")).toContainText("الوجه ٢٤٩");
  await dialog.getByLabel("الوجه الذي سيبدأ منه").fill("250");
  await expect(page.getByTestId("position-new")).toContainText("الرعد ٦ – ١٣");
  await expect(page.getByTestId("position-new")).toContainText("المرحلة ٣");
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await dialog.getByRole("button", { name: "التالي" }).click();
  await expect(dialog).toContainText("الموضع القديم");
  await expect(dialog).toContainText("الوجه ٢٤ ·");
  await expect(dialog).toContainText("الوجه ٢٥٠ ·");
  await expect(page.getByTestId("position-done").getByRole("listitem")).toHaveText(["المرحلة ١ كاملة", "المرحلة ٢ كاملة", "المرحلة ٣: من الوجه ٢٠٢ إلى ٢٤٩"]);
  await expect(page.getByTestId("position-left").getByRole("listitem")).toHaveText(["المرحلة ٣: من الوجه ٢٥٠ إلى ٣٠١", "المرحلة ٤ كاملة", "المرحلة ٥ كاملة", "المرحلة ٦ كاملة"]);
  expect(sent).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await dialog.getByRole("button", { name: "تأكيد التعديل" }).click();
  await expect(page.getByText("عُدّل موضع حافظ تجريبي: يبدأ من الوجه ٢٥٠.")).toBeVisible();
  expect(sent).toEqual([{ studentId: "h1", page: 250, certifyPrevious: false, fromNas: false }]);
});

test("الرجوع يذكر بقاء السجلّ، والاعتماد يُرسل عند اختياره وحده", async ({ page }) => {
  const sent = await open(page);
  await page.getByRole("button", { name: "تعديل موضع الحافظ" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("الوجه الذي سيبدأ منه").fill("20");
  await expect(dialog.getByRole("checkbox")).toHaveCount(0); // لا مرحلة قبلها
  await dialog.getByRole("button", { name: "التالي" }).click();
  await expect(dialog).toContainText("٤ أوجه");
  await expect(dialog).toContainText("تواريخها وأخطاؤها السابقة باقية.");
  await dialog.getByRole("button", { name: "رجوع" }).click();
  await dialog.getByLabel("الوجه الذي سيبدأ منه").fill("250");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "التالي" }).click();
  await expect(dialog).toContainText("اعتماد المراحل السابقة: ١، ٢");
  await dialog.getByRole("button", { name: "تأكيد التعديل" }).click();
  await expect.poll(() => sent).toEqual([{ studentId: "h1", page: 250, certifyPrevious: true, fromNas: false }]);
});

test("«من الناس»: يبدأ من أوّل السادسة، والتأكيد يعرض المحفوظ وغير المحفوظ بترتيبه", async ({ page }) => {
  const sent = await open(page);
  await page.getByRole("button", { name: "تعديل موضع الحافظ" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "من الناس" }).check();
  await expect(dialog.getByLabel("الوجه الذي سيبدأ منه")).toHaveValue("٥٠٣");
  await dialog.getByLabel("الوجه الذي سيبدأ منه").fill("420");
  await expect(page.getByTestId("position-new")).toContainText("الأحزاب ١٦ – ٢٢ · المرحلة ٥");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "التالي" }).click();
  // رأس النافذة الطويلة لا تغطّيه ترويسة الصفحة.
  await dialog.getByRole("button", { name: "إغلاق" }).click({ trial: true });
  await expect(page.getByTestId("position-done").getByRole("listitem")).toHaveText(["المرحلة ٦ كاملة", "المرحلة ٥: من الوجه ٤٠٢ إلى ٤١٩"]);
  await expect(page.getByTestId("position-left").getByRole("listitem")).toHaveText(["المرحلة ٥: من الوجه ٤٢٠ إلى ٥٠٢", "المرحلة ٤ كاملة", "المرحلة ٣ كاملة", "المرحلة ٢ كاملة", "المرحلة ١ كاملة"]);
  await expect(dialog).toContainText("اعتماد المراحل السابقة: ٦");
  await expect(dialog).toContainText("أوجهٌ تعود للحفظ");
  await dialog.getByRole("button", { name: "تأكيد التعديل" }).click();
  await expect.poll(() => sent).toEqual([{ studentId: "h1", page: 420, certifyPrevious: true, fromNas: true }]);
});

test("المشرف لا يرى الزرّ", async ({ page }) => {
  await open(page, false);
  await expect(page.getByRole("button", { name: "تعديل موضع الحافظ" })).toHaveCount(0);
});
