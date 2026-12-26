/** صفحة الحفّاظ: البحث والفلاتر والبطاقة المختصرة، والإلحاق من الأسفل، والتعليق والإرجاع. كلّ الطلبات مُزوَّرة، والأسماء تجريبيّة. */
import { test, expect, type Page } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });
const hafiz = (i: number, x: object = {}) => ({ studentId: `h${i}`, name: `حافظ تجريبي ${i}`, stage: i, supervisorId: "s1", supervisorName: "مشرف تجريبي", deliveryMode: "IN_PERSON", track: 1, mode: "ACTIVE", tilawaEnabled: false, memorized: i * 100, paused: null, ...x });
const HUFFAZ = [hafiz(1), hafiz(2, { supervisorId: null, supervisorName: null, deliveryMode: "REMOTE", track: 2 }), hafiz(3, { mode: "REVIEW_ONLY" }), hafiz(4, { supervisorId: null, supervisorName: null, paused: { since: "2026-12-10T09:00:00Z", reason: "سفر" } })];
const KHATM = { kind: "DATE", date: "2028-06-10", previousDate: "2028-07-01", remainingUnits: 400, holidaysThrough: "2028-06-10", donePct: 16 };

async function open(page: Page, o: { roles?: string[]; canManage?: boolean; locale?: string; width?: number } = {}): Promise<object[]> {
  const sent: object[] = [], canManage = o.canManage ?? true;
  await page.setViewportSize({ width: o.width ?? 390, height: 844 });
  await page.context().addCookies([{ name: "albrrak.locale", value: o.locale ?? "ar", domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name: "مدير تجريبي", roles: o.roles ?? [], muddakirStaff: [canManage ? "MANAGER" : "SUPERVISOR"], student: null } }));
  await page.route("**/api/khatm?*", (r) => r.fulfill({ json: Object.fromEntries(HUFFAZ.map((h) => [h.studentId, KHATM])) }));
  await page.route("**/api/muddakir", (r) => {
    if (r.request().method() === "POST") { sent.push(r.request().postDataJSON() as object); return r.fulfill({ json: { ok: true } }); }
    return r.fulfill({ json: { canManage, hafiz: canManage ? HUFFAZ : HUFFAZ.slice(0, 1), supervisors: canManage ? [{ id: "s1", name: "مشرف تجريبي", load: 2, max: 4, full: false }, { id: "s2", name: "مشرف ممتلئ", load: 4, max: 4, full: true }] : [], tracks: canManage ? [1, 2] : [] } });
  });
  await page.goto("/admin/muddakir");
  await expect(page.getByTestId("hafiz-card").first()).toBeVisible({ timeout: 15_000 });
  return sent;
}
const cards = (page: Page) => page.getByTestId("hafiz-card");
const shot = async (page: Page, name: string, fullPage = false) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage }); };
const noScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("بحثٌ وفلاتر بأعدادها، وبطاقةٌ مختصرة تُفتح لكلّ ما كان في الصفّ", async ({ page }) => {
  await open(page);
  await expect(cards(page)).toHaveCount(4);
  await expect(page.getByRole("button", { name: "الكل 4" })).toHaveAttribute("aria-pressed", "true");
  await expect(cards(page).nth(1)).toContainText("المرحلة 2");
  for (const x of ["عن بُعد", "وجهان/يوم", "بلا مشرف", "200 من 604"]) await expect(cards(page).nth(1)).toContainText(x);
  await expect(page.getByTestId("hafiz-open")).toHaveCount(0);
  await shot(page, "huffaz");

  await page.getByRole("button", { name: "بلا مشرف 1" }).click();
  await expect(cards(page)).toHaveCount(1); // المعلّق بلا مشرفٍ ليس في انتظار مشرف
  await page.getByRole("button", { name: "معلّق 1" }).click();
  await expect(cards(page)).toContainText("حافظ تجريبي 4");
  await page.getByRole("button", { name: "الكل 4" }).click();
  await page.getByRole("searchbox").fill("تجريبي 3");
  await expect(cards(page)).toHaveCount(1);
  await page.getByRole("searchbox").fill("");

  await cards(page).first().getByRole("button").first().click();
  const opened = page.getByTestId("hafiz-open");
  for (const x of ["تعديل موضع الحافظ", "تعيين المشرف", "إيقافٌ عند المرحلة", "مُعين التسميع", "تعليق مؤقت"]) await expect(opened.getByRole("button", { name: x })).toBeVisible();
  await expect(opened.getByRole("link", { name: "تقرير الحافظ" })).toHaveAttribute("href", "/admin/muddakir/overview?hafiz=h1");
  await expect(opened.getByTestId("khatm-line")).toContainText("2028");
  await expect(page.getByRole("link", { name: "استيراد حفّاظ" })).toBeVisible();
  for (const b of await opened.getByRole("button").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await noScroll(page);
  await shot(page, "huffaz-open", true);
});

test("تعليقٌ بسبب، وإرجاع، وتعيين مشرفٍ لا يُختار فيه الممتلئ", async ({ page }) => {
  const sent = await open(page);
  await cards(page).first().getByRole("button").first().click();
  await page.getByRole("button", { name: "تعليق مؤقت" }).click();
  await page.getByLabel("السبب (اختياريّ)").fill("سفر");
  await shot(page, "huffaz-pause");
  await page.getByRole("dialog").getByRole("button", { name: "تعليق مؤقت" }).click();
  await expect(page.getByRole("status")).toContainText("عُلّق حافظ تجريبي 1 مؤقّتاً.");

  await cards(page).nth(3).getByRole("button").first().click();
  await expect(page.getByTestId("hafiz-open")).toContainText("سفر");
  await shot(page, "huffaz-paused", true);
  await page.getByRole("button", { name: "إرجاع" }).click();
  await expect(page.getByRole("status")).toContainText("رجع حافظ تجريبي 4.");

  await cards(page).nth(1).getByRole("button").first().click();
  await page.getByRole("button", { name: "تعيين المشرف" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: /مشرف ممتلئ/ })).toBeDisabled();
  await shot(page, "huffaz-supervisor");
  await page.getByRole("dialog").getByRole("button", { name: /مشرف تجريبي/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sent).toEqual([{ action: "pause", studentId: "h1", reason: "سفر" }, { action: "return", studentId: "h4" }, { action: "assign", studentId: "h2", supervisorId: "s1" }]);
});

test("«+ إلحاق حافظ» ثابتٌ ويفتح نافذةً سفليّة بمسارات النظام وحدها", async ({ page }) => {
  await open(page, { width: 360 });
  const fab = page.getByRole("button", { name: "+ إلحاق حافظ" });
  await expect(fab).toBeInViewport({ ratio: 1 });
  await fab.click();
  const box = (await page.getByRole("dialog").boundingBox())!;
  expect(Math.round(box.y + box.height)).toBe(844);
  await expect(page.getByLabel("المسار").getByRole("option")).toHaveText(["1 وجه/يوم", "وجهان/يوم"]);
  await expect(page.getByRole("dialog").getByRole("button", { name: "إلحاق", exact: true })).toBeDisabled();
  await noScroll(page);
  await shot(page, "huffaz-enroll");
});

test("المشرف: حفّاظه للقراءة، بلا أزرارٍ ولا إلحاق", async ({ page }) => {
  await open(page, { canManage: false });
  await cards(page).first().getByRole("button").click();
  await expect(page.getByTestId("hafiz-open").getByTestId("khatm-line")).toBeVisible();
  await expect(page.getByTestId("hafiz-open").getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /إلحاق/ })).toHaveCount(0);
});

for (const locale of ["en", "ru"])
  test(`${locale}: بلا نصٍّ عربيٍّ ولا تمريرٍ أفقيّ`, async ({ page }) => {
    await open(page, { locale, width: 360 });
    await cards(page).first().getByRole("button").first().click();
    expect((await page.locator("main").innerText()).replace(/تجريبي|حافظ|مشرف|مدير/g, "")).not.toMatch(/[\u0600-\u06FF]/);
    await noScroll(page);
  });

test("«فصل من البرنامج» لإدارة المنصّة وحدها", async ({ page }) => {
  await open(page);
  await cards(page).first().getByRole("button").first().click();
  await expect(page.getByRole("link", { name: "فصل من البرنامج" })).toHaveCount(0);
  await open(page, { roles: ["SUPER_ADMIN"] });
  await cards(page).first().getByRole("button").first().click();
  await expect(page.getByRole("link", { name: "فصل من البرنامج" })).toHaveAttribute("href", "/admin/muddakir/expel?hafiz=h1");
  await noScroll(page);
  await shot(page, "expel-0", true);
});
