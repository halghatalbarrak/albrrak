/** «تعديل موضع الحافظ» في صفحة مُدَّكِر: الاختيار والتأكيد، ولمدير البرنامج وحده. بيانات وهميّة. */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
// مصحفٌ حقيقيٌّ من بيانات المستودع، والحدود بالصفحات كما يشتقّها الخادم.
const FACES = (JSON.parse(readFileSync("mushaf_faces.json", "utf8")) as { page: number; fromSurah: number; fromAyah: number; toSurah: number; toAyah: number }[]).sort((a, b) => a.page - b.page);
const STAGE_PAGES = [[1, 1, 101], [2, 102, 201], [3, 202, 301], [4, 302, 401], [5, 402, 502], [6, 503, 604]];
const MAP = {
  faces: FACES,
  stages: STAGE_PAGES.map(([stage, startPage, endPage]) => ({ stage, startJuz: stage * 5 - 4, endJuz: stage * 5, startPage, endPage })),
  juz: [{ juz: 30, startPage: 582, endPage: 604 }],
};
const POSITION = { ...MAP, page: 24, fromNas: false, memorized: [[1, 23]], passedStages: [], last: { from: 1, to: 24, at: "2026-05-10T09:00:00.000Z", by: "مدير تجريبي" } };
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
  await page.getByTestId("hafiz-card").getByRole("button").first().click({ timeout: 15_000 });
  await expect(page.getByTestId("hafiz-open")).toBeVisible();
  return sent;
}

const START = "من: الوجه";
const startBox = (page: Page) => page.getByRole("region", { name: "يبدأ الجديد من" });

test("المتّصل: «كلّ ما قبل البداية محفوظ» بضغطة، والخلاصة قبل الحفظ", async ({ page }) => {
  const sent = await open(page);
  await page.getByRole("button", { name: "تعديل موضع الحافظ" }).click();
  const dialog = page.getByRole("dialog"), next = dialog.getByRole("button", { name: "التالي" });
  await expect(dialog).toContainText("مدير تجريبي");
  await expect(next).toBeDisabled(); // لم يتغيّر شيء
  await startBox(page).getByLabel(START).fill("٦٠٥");
  await expect(dialog).toContainText("اكتب رقماً من 1 إلى 604.");
  await startBox(page).getByLabel(START).fill("250");
  await expect(page.getByTestId("position-new")).toContainText("الوجه 250 · الرعد");
  await startBox(page).getByRole("button", { name: "كلّ ما قبل البداية محفوظ" }).click();
  await next.click();
  await expect(page.getByTestId("position-done")).toContainText("الأوجه 1–249");
  await expect(page.getByTestId("position-done")).toContainText("المرحلة 1 كاملة، المرحلة 2 كاملة");
  await expect(page.getByTestId("position-left").getByRole("listitem").first()).toContainText("المرحلة 3: الأوجه 250–301");
  expect(sent).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await dialog.getByRole("button", { name: "تأكيد التعديل" }).click();
  await expect(page.getByText("عُدّل موضع حافظ تجريبي: يبدأ من الوجه 250.")).toBeVisible();
  expect(sent).toEqual([{ studentId: "h1", page: 250, certifyPrevious: false, fromNas: false, memorized: [[1, 249]] }]);
});

test("إنقاص المحفوظ يذكر بقاء السجلّ، والاعتماد يُرسل عند اختياره وحده", async ({ page }) => {
  const sent = await open(page);
  await page.getByRole("button", { name: "تعديل موضع الحافظ" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("إلى: الوجه").fill("19");
  await expect(dialog.getByRole("checkbox")).toHaveCount(0); // لا مرحلة كاملة
  await dialog.getByRole("button", { name: "التالي" }).click();
  await expect(dialog).toContainText("4 أوجه");
  await expect(dialog).toContainText("تواريخها وأخطاؤها السابقة باقية.");
  await dialog.getByRole("button", { name: "رجوع" }).click();
  await dialog.getByLabel("إضافة مرحلة أو جزء كامل").selectOption({ label: "المرحلة 2" });
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "التالي" }).click();
  await expect(dialog).toContainText("اعتماد المراحل المحفوظة كاملةً: 2");
  await dialog.getByRole("button", { name: "تأكيد التعديل" }).click();
  await expect.poll(() => sent).toEqual([{ studentId: "h1", page: 24, certifyPrevious: true, fromNas: false, memorized: [[1, 19], [102, 201]] }]);
});

test("حالةٌ متفرّقة «من الناس»: ق–الناس ثمّ الأحقاف–الوجه 508، والوجه المشترك بقرار المدير", async ({ page }) => {
  const sent = await open(page);
  await page.getByRole("button", { name: "تعديل موضع الحافظ" }).click();
  const dialog = page.getByRole("dialog"), next = dialog.getByRole("button", { name: "التالي" });
  await dialog.getByRole("radio", { name: "من الناس" }).check();
  await dialog.getByRole("button", { name: "حذف النطاق" }).click();
  const range = page.getByTestId("memorized-range");
  await dialog.getByRole("button", { name: "إضافة نطاق" }).click();
  await range.nth(0).getByLabel("من: السورة").selectOption({ label: "ق" });
  await range.nth(0).getByLabel("إلى: السورة").selectOption({ label: "الناس" });
  await expect(page.getByTestId("shared-502")).toHaveCount(0); // ق أوّل وجهها: لا مشترك
  await dialog.getByRole("button", { name: "إضافة نطاق" }).click();
  await range.nth(1).getByLabel("من: السورة").selectOption({ label: "الأحقاف" });
  await range.nth(1).getByLabel("إلى: الوجه").fill("508");
  await expect(range.nth(1)).toContainText("الأوجه 502–508");
  await expect(range.nth(1).getByLabel("من: السورة")).toHaveValue("46"); // تبقى السورة ظاهرة
  await expect(range.nth(1).getByLabel("إلى: السورة")).toHaveValue("47");
  // الوجه ٥٠٢: الجاثية والأحقاف. لا يُكمل حتى يقرّره.
  await expect(page.getByTestId("shared-502")).toContainText("الجاثية");
  await expect(next).toBeDisabled();
  await page.getByTestId("shared-502").getByRole("radio", { name: "غير محفوظ" }).check();
  await expect(startBox(page).getByLabel(START)).toHaveValue("509"); // أوّل الباقي تلقائيّاً
  await next.click();
  await expect(page.getByTestId("position-done").getByRole("listitem")).toHaveText([/الأوجه 503–508 · الأحقاف 6 – محمد 19/, /الأوجه 518–604 · ق 1 – الناس 6/]);
  const left = page.getByTestId("position-left").getByRole("listitem");
  await expect(left.nth(0)).toHaveText(/المرحلة 6: الأوجه 509–517 · محمد 20 – الحجرات 18/);
  await expect(left.nth(1)).toHaveText(/المرحلة 5 كاملة/);
  await expect(left).toHaveCount(6);
  // رأس النافذة الطويلة لا تغطّيه ترويسة الصفحة.
  await dialog.getByRole("button", { name: "إغلاق" }).click({ trial: true });
  await dialog.getByRole("button", { name: "تأكيد التعديل" }).click();
  await expect.poll(() => sent).toEqual([{ studentId: "h1", page: 509, certifyPrevious: false, fromNas: true, memorized: [[503, 508], [518, 604]] }]);
});

test("الإلحاق: محفوظٌ سابق بخلاصته قبل الحفظ", async ({ page }) => {
  const sent = await open(page);
  await page.getByRole("button", { name: "+ إلحاق حافظ" }).click();
  await page.getByText("له محفوظٌ سابق").click();
  const box = page.getByTestId("enroll-position");
  await box.getByLabel("إضافة مرحلة أو جزء كامل").selectOption({ label: "الجزء 30" });
  await expect(box.getByTestId("position-done")).toContainText("الأوجه 582–604");
  await expect(box.getByTestId("position-left").getByRole("listitem").first()).toContainText("المرحلة 1 كاملة");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(sent).toEqual([]);
});

test("المشرف لا يرى الزرّ", async ({ page }) => {
  await open(page, false);
  await expect(page.getByRole("button", { name: "تعديل موضع الحافظ" })).toHaveCount(0);
});
