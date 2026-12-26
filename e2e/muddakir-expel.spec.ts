/** «فصل من البرنامج»: التعليق أوّلاً، ثمّ ما سيُحذف وعدده، ثمّ كتابة الاسم. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });
const NAME = "حافظ تجريبي أول";
const DATA = {
  studentId: "h1", name: NAME, paused: false, keep: [] as string[], listeningTo: 2, undelivered: 1,
  program: [["enrolment", 3], ["days", 214], ["pages", 120], ["errors", 46], ["tests", 5], ["people", 4], ["quran", 31], ["points", 180], ["messages", 6], ["log", 92]].map(([group, count]) => ({ group, count })),
  account: [["login", 6], ["guardians", 1], ["baydar", 14], ["notes", 3], ["chats", 22]].map(([group, count]) => ({ group, count })),
};
async function open(page: Page, o: { data?: object; locale?: string; reply?: (body: object) => { status: number; json: object } } = {}) {
  const sent: object[] = [];
  await page.setViewportSize({ width: 360, height: 780 });
  await page.context().addCookies([{ name: "albrrak.locale", value: o.locale ?? "ar", domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name: "مدير تجريبي", roles: ["SUPER_ADMIN"], muddakirStaff: [], student: null } }));
  let paused = false;
  await page.route("**/api/muddakir", (r) => { sent.push(r.request().postDataJSON() as object); paused = true; return r.fulfill({ json: { ok: true } }); });
  await page.route("**/api/muddakir/expel**", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: { ...DATA, paused, ...o.data } });
    const body = r.request().postDataJSON() as object;
    sent.push(body);
    return r.fulfill(o.reply?.(body) ?? { json: { accountDeleted: true } });
  });
  await page.goto("/admin/muddakir/expel?hafiz=h1");
  await expect(page.getByTestId("pause-first")).toBeVisible({ timeout: 15_000 });
  return sent;
}
const shot = async (page: Page, name: string) => { if (!process.env.SHOTS) return; await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(200); await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }); };
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

test("التعليق هو الظاهر أوّلاً، ولا قائمة حذفٍ ولا زرّه قبل طلبها", async ({ page }) => {
  const sent = await open(page);
  await expect(page.getByTestId("doomed-program")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "احذفه نهائياً" })).toHaveCount(0);
  await expect(page.getByTestId("pause-first").getByRole("button")).toBeInViewport({ ratio: 1 });
  await fits(page); await shot(page, "expel-1");
  await page.getByTestId("pause-first").getByRole("button", { name: "تعليق مؤقت" }).click();
  await expect(page.getByRole("status")).toContainText("ولم يُحذف شيء");
  await expect(page.getByTestId("pause-first")).toContainText("هو معلّق الآن");
  expect(sent).toEqual([{ action: "pause", studentId: "h1" }]);
});

test("القائمة بأعدادها، والزرّ لا يعمل إلّا بالاسم كاملاً", async ({ page }) => {
  const sent = await open(page);
  await page.getByRole("button", { name: "أريد الفصل النهائي" }).click();
  await expect(page.getByTestId("doomed-program")).toContainText("214 سجل");
  await expect(page.getByTestId("doomed-account")).toContainText("يُحذف حسابه أيضاً");
  await expect(page.getByText("ترجع إلى المخزون: 1")).toBeVisible();
  const go = page.getByRole("button", { name: "احذفه نهائياً" }), field = page.getByRole("textbox");
  await expect(go).toBeDisabled();
  await field.fill("حافظ تجريبي");
  await expect(go).toBeDisabled();
  await field.fill(NAME);
  await expect(go).toBeEnabled();
  for (const b of await page.locator("form button, form input").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await fits(page); await shot(page, "expel-2");
  await go.click();
  await expect(page.getByRole("status")).toContainText("حُذف سجلّه في مُدَّكِر وحسابه");
  await shot(page, "expel-4");
  expect(sent).toEqual([{ studentId: "h1", name: NAME, account: true }]);
});

test("من يبقى حسابه يُذكر سببه، وما رفضه الخادم يظهر ولا يُقال «تم»", async ({ page }) => {
  await open(page, { data: { keep: ["ROLE", "CHILDREN"], account: [], undelivered: 0, listeningTo: 0 }, reply: () => ({ status: 400, json: { error: "هو في يومٍ قرآنيٍّ مفتوح.", key: "expelQuranDayOpen" } }) });
  await page.getByRole("button", { name: "أريد الفصل النهائي" }).click();
  await expect(page.getByTestId("doomed-account")).toContainText("له أبناء في المنصة");
  await expect(page.getByTestId("doomed-account")).not.toContainText("يُحذف حسابه أيضاً");
  await shot(page, "expel-3");
  await page.getByRole("textbox").fill(NAME);
  await page.getByRole("button", { name: "احذفه نهائياً" }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("يومٍ قرآنيٍّ مفتوح");
  await expect(page.getByText("تم الفصل النهائي")).toHaveCount(0);
});

for (const locale of ["en", "ru"]) test(`بلا عربيّةٍ غير الاسم، وبلا تمرير: ${locale}`, async ({ page }) => {
  await open(page, { locale });
  await page.getByRole("button", { name: locale === "en" ? "I want to dismiss him for good" : "Отчислить окончательно" }).click();
  const text = (await page.getByTestId("doomed-program").innerText()) + (await page.getByTestId("doomed-account").innerText());
  expect(text).not.toMatch(/[\u0600-\u06FF]/);
  await fits(page);
});
