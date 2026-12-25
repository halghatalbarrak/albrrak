/** «اليوم القرآنيّ»: قسم المسمّعين، ورابط تسجيلهم، وشاشتهم. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const LINK = { id: "i1", url: "https://example.test/listener/join?token=abc", expiresAt: "2027-01-01T09:00:00.000Z" };
const ADMIN = {
  invites: [] as object[],
  listeners: [
    { userId: "l1", name: "مسمّع تجريبي أول", phone: "+966500000001", stopped: false, studentIds: ["h1"] },
    { userId: "l2", name: "مسمّع تجريبي ثانٍ", phone: "+966500000002", stopped: false, studentIds: ["h2"] },
    { userId: "l3", name: "مسمّع تجريبي ثالث", phone: "+966500000003", stopped: true, studentIds: [] },
  ],
  hafiz: ["أول", "ثانٍ", "ثالث", "رابع"].map((x, i) => ({ studentId: `h${i + 1}`, name: `حافظ تجريبي ${x}` })),
};
const MINE = { listenerId: "user-1", dayId: null, hafiz: [
  { id: "h1", name: "حافظ تجريبي أول", pages: 71, memorized: [{ from: 1, to: 49, fromSurah: 1, toSurah: 2 }, { from: 582, to: 603, fromSurah: 78, toSurah: 111 }, { from: 604, to: 604, fromSurah: 112, toSurah: 114 }] },
  { id: "h2", name: "حافظ تجريبي ثانٍ", pages: 0, memorized: [] },
] };

async function setup(page: Page, me: object | null, locale = "ar") {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  if (me) await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", roles: [], muddakirStaff: [], ...me } }));
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

test("المدير: ينشئ الرابط ويرسله، ويسند بالبحث والاختيار المتعدّد، ويوقف", async ({ page }) => {
  await setup(page, { muddakirStaff: ["MANAGER"] });
  const sent: Record<string, unknown>[] = [];
  let invites: object[] = [];
  await page.route("**/api/muddakir/listeners", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: { ...ADMIN, invites } });
    const body = r.request().postDataJSON() as Record<string, unknown>;
    sent.push(body);
    if (body.action === "invite") invites = [LINK];
    if (body.action === "stopInvite") invites = [];
    return r.fulfill({ json: { ok: true } });
  });
  await page.goto("/admin/muddakir/listeners");
  await page.getByRole("button", { name: "إنشاء رابط تسجيل" }).click();
  const link = page.getByTestId("listener-link");
  await expect(link.getByRole("textbox")).toHaveValue(LINK.url);
  expect(decodeURIComponent((await link.getByRole("link", { name: "إرسال بالواتساب" }).getAttribute("href"))!)).toContain(LINK.url);
  await fits(page);
  await link.getByRole("button", { name: "إيقاف الرابط" }).click();
  await expect(link).toHaveCount(0);

  await expect(page.getByTestId("listener")).toHaveCount(3);
  await page.getByTestId("listener").first().getByRole("button", { name: "إسناد الحفّاظ" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(1);
  await expect(dialog).toContainText("عند مسمّع تجريبي ثانٍ");
  await dialog.getByRole("searchbox").fill("رابع");
  await expect(dialog.getByRole("checkbox")).toHaveCount(1);
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("searchbox").fill("");
  await dialog.getByRole("checkbox", { name: /ثالث/ }).check();
  await dialog.getByRole("button", { name: "حفظ (٣)" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByTestId("listener").first().getByRole("button", { name: "إيقاف المسمّع" }).click();
  await expect(page.getByTestId("listener").nth(2)).toContainText("موقوف");
  await page.getByTestId("listener").nth(2).getByRole("button", { name: "إعادته" }).click();
  await expect.poll(() => sent).toEqual([
    { action: "invite" }, { action: "stopInvite", id: "i1" }, { action: "assign", userId: "l1", studentIds: ["h1", "h4", "h3"] }, { action: "stop", userId: "l1" }, { action: "resume", userId: "l3" },
  ]);
});

test("مسمّعٌ جديد يسجّل من الرابط، ورقمٌ له حساب يُطلب منه الدخول به", async ({ page }) => {
  await setup(page, null);
  const sent: Record<string, unknown>[] = [];
  await page.route("**/api/listener/join**", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: { ok: true } });
    const body = r.request().postDataJSON() as Record<string, unknown>;
    sent.push(body);
    return body.phone === "0500000009" ? r.fulfill({ status: 400, json: { key: "listenerPhoneHasAccount" } }) : r.fulfill({ status: 201, json: { ok: true } });
  });
  await page.goto("/listener/join?token=abc");
  await page.getByLabel("الاسم").fill("مسمّع تجريبي");
  await page.getByLabel("رقم الجوال").fill("٠٥٠٠٠٠٠٠٠٩");
  await page.getByLabel("كلمة المرور (٨ أحرف فأكثر)").fill("12345678");
  await fits(page);
  await page.getByRole("button", { name: "تسجيل", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "لهذا الرقم حسابٌ في المنصّة" })).toBeVisible();
  await expect(page.getByLabel("كلمة مرور حسابك")).toHaveValue("");
  await expect(page.getByRole("button", { name: "دخول وإضافة الدور" })).toBeVisible();

  await page.getByRole("button", { name: "ليس لي حساب" }).click();
  await page.getByLabel("رقم الجوال").fill("0500000008");
  await page.getByLabel("كلمة المرور (٨ أحرف فأكثر)").fill("12345678");
  await page.getByRole("button", { name: "تسجيل", exact: true }).click();
  await expect(page.getByText("تمّ تسجيلك مسمّعاً.")).toBeVisible();
  await expect(page.getByRole("link", { name: "الدخول إلى المنصّة" })).toHaveAttribute("href", "/login");
  expect(sent.at(-1)).toEqual({ token: "abc", name: "مسمّع تجريبي", phone: "0500000008", password: "12345678" });
});

test("الرابط المنتهي لا يعرض نموذجاً", async ({ page }) => {
  await setup(page, null);
  await page.route("**/api/listener/join**", (r) => r.fulfill({ status: 400, json: { key: "listenerInviteInvalid" } }));
  await page.goto("/listener/join?token=old");
  await expect(page.getByText("انتهى هذا الرابط أو أُوقف", { exact: false })).toBeVisible();
  await expect(page.locator("form")).toHaveCount(0);
});

test("صاحب الحساب الداخل يضيف الدور إلى حسابه فتُفتح شاشته", async ({ page }) => {
  await setup(page, { roles: ["GUARDIAN"], isListener: true });
  const sent: unknown[] = [];
  await page.route("**/api/listener", (r) => r.fulfill({ json: MINE }));
  await page.route("**/api/listener/join**", (r) => { if (r.request().method() === "POST") sent.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true } }); });
  await page.goto("/listener/join?token=abc");
  await expect(page.getByText("أنت داخلٌ باسم مستخدم تجريبي.")).toBeVisible();
  await page.getByRole("button", { name: "أضف الدور إلى حسابي" }).click();
  await expect(page).toHaveURL(/\/listener$/);
  expect(sent).toEqual([{ token: "abc" }]);
  await expect(page.getByTestId("listener-hafiz")).toHaveCount(2);
});

for (const locale of ["ar", "en", "ru"])
  test(`شاشات المسمّعين بلغة ${locale} على ٣٦٠`, async ({ page }) => {
    await setup(page, { isListener: true, muddakirStaff: ["MANAGER"] }, locale);
    await page.route("**/api/listener", (r) => r.fulfill({ json: MINE }));
    await page.route("**/api/muddakir/listeners", (r) => r.fulfill({ json: { ...ADMIN, invites: [LINK] } }));
    await page.goto("/listener");
    await expect(page.getByTestId("listener-hafiz").first()).toContainText(locale === "ar" ? "الفاتحة – البقرة (ص ١–٤٩)" : "49");
    await fits(page);
    await page.goto("/admin/muddakir/listeners");
    const links = page.getByTestId("listener-links");
    await expect(links.getByTestId("listener-link")).toBeVisible();
    await fits(page);
    if (locale !== "ar") expect(await links.innerText()).not.toMatch(/[\u0600-\u06FF]/);
  });
