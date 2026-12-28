/** «متابعة الحفّاظ» و«مسيرة الحافظ» على الجوال. كلّ الطلبات مُزوَّرة، والأسماء تجريبيّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });
const pad = (marks: string, fill = "-") => (marks + fill.repeat(182)).slice(0, 182);
const row = (studentId: string, name: string, marks: string, x: object = {}) => ({ studentId, name, supervisorName: "مشرف تجريبي", paused: false, marks, ...x });
const HUFFAZ = [
  row("h1", "حافظ منتظم", pad("W" + "D".repeat(12) + "PDDDDDDDDPDDDDDDD", "D")),
  row("h2", "حافظ منقطع", pad("WNNNNNPDNNNDNNNNNDNNNNNDNNPNNN", "N")),
  row("h3", "حافظ متذبذب", pad("DDDNDNDPNDPDDDDNDDPEDPPDNNNDPD", "D")),
  row("h4", "حافظ جديد", pad("WDDN")),
  row("h5", "حافظ معلق", pad("E".repeat(40), "D"), { paused: true }),
];
const JOURNEY = {
  studentId: "h3", name: "حافظ متذبذب", supervisorName: "مشرف تجريبي", track: 1, memorizing: true, paused: false, today: "2026-12-27", joined: "2026-09-20",
  marks: ("DDDNDNDPNDPDDDDNDDPEDPPDNNNDPD" + "DDNDPDD".repeat(20)).slice(0, 98) + "-", review: ("DDDNDNDDNDDDDDDNDD-" + "DDDDN".repeat(30)).slice(0, 99),
  learned: ["2026-12-20", "2026-12-12", "2026-12-02", "2026-11-02"], report: true,
  quranDays: [{ on: "2026-12-24", attended: true, juz: 2, errors: 5, level: "pass" }, { on: "2026-12-10", attended: false, juz: 0, errors: 0, level: null }, { on: "2026-10-10", attended: true, juz: 1, errors: 1, level: "excellent" }],
  limits: { excellent: 2, pass: 10 },
};

async function open(page: Page, o: { width?: number; locale?: string; staff?: string; url?: string; journey?: object } = {}) {
  await page.setViewportSize({ width: o.width ?? 360, height: 800 });
  await page.context().addCookies([{ name: "albrrak.locale", value: o.locale ?? "ar", domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name: "مدير تجريبي", roles: [], muddakirStaff: [o.staff ?? "MANAGER"], student: null } }));
  await page.route("**/api/muddakir/follow", (r) => r.fulfill({ json: { today: "2026-12-27", hafiz: HUFFAZ } }));
  await page.route("**/api/muddakir/follow/h3", (r) => r.fulfill({ json: { ...JOURNEY, ...o.journey } }));
  await page.goto(o.url ?? "/admin/muddakir/follow");
  await expect(page.getByTestId(o.url ? "journey" : "follow-card").first()).toBeVisible({ timeout: 15_000 });
}
const cards = (page: Page) => page.getByTestId("follow-card");
const names = (page: Page) => cards(page).getByRole("heading").allTextContents();
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }); };
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("الأضعف أوّلاً، والأعداد تصفّي، والبحث بالاسم، ومن لا تكفي أيّامه بلا تصنيف", async ({ page }) => {
  await open(page);
  expect(await names(page)).toEqual(["حافظ منقطع", "حافظ متذبذب", "حافظ منتظم", "حافظ جديد", "حافظ معلق"]);
  for (const l of ["regular", "wavering", "cut"]) await expect(page.getByTestId(`level-${l}`)).toContainText("1");
  await expect(cards(page).nth(0)).toContainText("منقطع منذ 6 أيام");
  await expect(cards(page).nth(0).locator("i[data-kind]")).toHaveCount(30);
  await expect(cards(page).nth(1)).toContainText("آخر ورد: اليوم");
  await expect(cards(page).nth(2)).toContainText("متتالٍ 12 يوماً");
  await expect(cards(page).nth(3)).toContainText("جديد");
  await expect(cards(page).nth(3)).not.toContainText("%");
  await expect(cards(page).nth(4)).toContainText("معلّق مؤقتاً");
  await fits(page);
  await shot(page, "follow-360");

  await page.getByTestId("level-cut").click();
  expect(await names(page)).toEqual(["حافظ منقطع"]);
  await page.getByTestId("level-cut").click();
  await page.getByRole("button", { name: "جديد 1" }).click();
  expect(await names(page)).toEqual(["حافظ جديد"]);
  await page.getByRole("button", { name: "جديد 1" }).click();
  await page.getByRole("searchbox").fill("متذبذب");
  expect(await names(page)).toEqual(["حافظ متذبذب"]);
  await page.getByRole("searchbox").fill("");

  await page.getByRole("button", { name: "3 أشهر" }).click();
  await expect(cards(page).first().locator("i[data-kind]")).toHaveCount(13);
  await page.getByRole("button", { name: "6 أشهر" }).click();
  await expect(cards(page).first().locator("i[data-kind]")).toHaveCount(26);
  for (const b of await page.getByTestId("follow").getByRole("button").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await fits(page);
  await shot(page, "follow-360-6m");
});

test("المسيرة: التقويم الهجريّ والأرقام والأشهر، والرجوع إلى القائمة", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "فتح مسيرة حافظ متذبذب" }).click();
  await expect(page).toHaveURL(/hafiz=h3/);
  await expect(page.getByText("مشرفه: مشرف تجريبي · المسار: وجه في اليوم")).toBeVisible();
  await expect(page.getByTestId("commitment")).toContainText("%");
  await expect(page.getByTestId("learned")).toHaveText("3أوجه حفظها");
  await expect(page.getByTestId("streak")).toHaveText("3أيام متتالية");
  const cal = page.getByTestId("calendar");
  await expect(page.getByRole("heading", { name: "يوماً بيوم · رجب 1448" })).toBeVisible();
  await expect(cal.locator("i")).toHaveCount(30);
  await expect(cal.locator('i[data-kind="future"]')).toHaveCount(12); // اليوم 18 رجب
  await expect(cal.locator("i").nth(17)).toHaveAttribute("aria-label", /أتم ورده/);
  await expect(page.getByTestId("months").getByRole("listitem")).toHaveCount(3);
  await expect(page.getByTestId("months").getByRole("listitem").last()).toContainText("رجب");
  // برنامج الحصاد مرّة أو مرّتان في الفصل: سجلّه كلّه مهما كانت المدّة.
  const quran = page.getByTestId("quran-day");
  for (const text of ["مرة أو مرتين في الفصل، من بعد صلاة الفجر إلى العصر", "حضر 2 من 3", "2.0", "مستواه في 15 رجبناجح", "مميز: خطآن فأقل في الجزء", "ناجح: أكثر من خطأين إلى 10 في الجزء", "غير متقن: أكثر من 10 أخطاء في الجزء"]) await expect(quran).toContainText(text);
  await expect(page.getByRole("link", { name: "التقرير الكامل" })).toHaveAttribute("href", "/admin/muddakir/overview?hafiz=h3");
  await fits(page);
  await shot(page, "journey-360");
  await page.getByRole("button", { name: "الشهر السابق" }).click();
  await expect(page.getByRole("heading", { name: /جمادى الآخرة/ })).toBeVisible();
  await page.getByRole("button", { name: "3 أشهر" }).click();
  await expect(quran).toContainText("حضر 2 من 3");
  await page.goBack();
  await expect(cards(page).first()).toBeVisible();
});

test("المشرف: الصفحة في قائمته، والمسيرة بلا رابط تقرير الإدارة", async ({ page }) => {
  await open(page, { staff: "SUPERVISOR", url: "/admin/muddakir/follow?hafiz=h3", journey: { report: false, marks: "WD-", review: "---", learned: [], quranDays: [] }, width: 1280 });
  await expect(page.getByTestId("commitment")).toContainText("جديد");
  await expect(page.getByText("لا يوجد في هذه المدة")).toHaveCount(1);
  await expect(page.getByTestId("quran-day")).toContainText("لم يُقم برنامج الحصاد بعد");
  await expect(page.getByRole("link", { name: "التقرير الكامل" })).toHaveCount(0);
  await expect(page.locator('a[href="/admin/muddakir/follow"]').first()).toBeAttached();
  await shot(page, "journey-1280");
});

for (const locale of ["en", "ru"]) test(`بلغة ${locale} بلا نصٍّ عربيّ`, async ({ page }) => {
  await open(page, { locale });
  await fits(page);
  await shot(page, `follow-${locale}`);
  const own = async () => (await page.locator("main").innerText()).replace(/حافظ \S+|مشرف تجريبي/g, "");
  expect(await own()).not.toMatch(/[؀-ۿ]/);
  await cards(page).nth(1).getByRole("button").click();
  await expect(page.getByTestId("journey").getByTestId("calendar")).toBeVisible();
  await fits(page);
  await shot(page, `journey-${locale}`);
  expect(await own()).not.toMatch(/[؀-ۿ]/);
});
