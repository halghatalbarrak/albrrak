/** E2E — تقريرا برنامج الحصاد والشهر: الرسم والصور والنشر، على 360 وباللغات الثلاث، ومع القلّة والأصفار. كلّ الطلبات مُزوَّرة. */
import { readFileSync } from "node:fs";
import { expect, test, type Download, type Page } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });
const DAY = { kind: "day", id: "d1", date: "2026-12-26", makeup: false, juz: 136, change: 15, attendance: { attended: 17, apologised: 2, absent: 1 }, mastery: { excellent: 7, pass: 9, fail: 1, short: 0 }, errorsPerJuz: 3, listeners: 68, faces: 2720 };
const MONTH = {
  kind: "month", id: "1448-06", date: "2026-11-11", until: null, newFaces: 1240, change: 12, beneficiaries: 206, reviewFaces: 9860, attendance: 91,
  trend: [["2026-06-16", 820], ["2026-07-16", 905], ["2026-08-14", 870], ["2026-09-12", 1010], ["2026-10-12", 1107], ["2026-11-11", 1240]].map(([date, faces]) => ({ date, faces })),
  khatm: 2, stages: 11, gifts: 38, juz: 430, exams: { excellent: 22, pass: 42, fail: 7 },
  goals: { date: "2026-12-10", until: "2026-12-26", rows: [{ key: "faces", done: 760, target: 1300 }, { key: "exams", done: 31, target: 70 }, { key: "students", done: 6, target: 10 }] },
};
const DAYS = [{ id: "d1", date: DAY.date, makeup: false, published: false }], MONTHS = [{ id: "1448-07", date: "2026-12-10", complete: false, published: false }, { id: "1448-06", date: MONTH.date, complete: true, published: true }];

async function open(page: Page, o: { roles?: string[]; locale?: string; day?: object; month?: object; limits?: object; list?: object; contact?: string } = {}) {
  const posts: Record<string, unknown>[] = [];
  await page.context().addCookies([{ name: "albrrak.locale", value: o.locale ?? "ar", url: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000" }]);
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key); };
  }, SESSION);
  const admin = !o.roles;
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name: "مستخدم تجريبي", roles: o.roles ?? ["SUPER_ADMIN"], muddakirStaff: [], student: null } }));
  await page.route(/\/api\/reports(\?|$)/, (r) => {
    if (r.request().method() === "POST") { posts.push(r.request().postDataJSON() as Record<string, unknown>); return r.fulfill({ json: { ok: true } }); }
    const kind = new URL(r.request().url()).searchParams.get("kind");
    if (!kind) return r.fulfill({ json: o.list ?? { manage: { day: admin, month: admin }, days: DAYS, months: MONTHS } });
    return r.fulfill({ json: { report: kind === "day" ? o.day ?? DAY : o.month ?? MONTH, limits: o.limits ?? { excellent: 2, pass: 10 }, published: kind === "month", changed: false, contact: o.contact ?? null, goals: admin && kind === "month" ? { faces: 1300, exams: 70, students: 10 } : null } });
  });
  await page.goto("/reports");
  return posts;
}
const sheet = (page: Page) => page.getByTestId("sheet");
const ready = async (page: Page, n: number) => { await expect(sheet(page)).toHaveCount(n); for (let i = 0; i < n; i++) await expect(sheet(page).nth(i)).toHaveAttribute("data-ready", "true"); };
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  const { writeFileSync } = await import("node:fs");
  const urls = await sheet(page).evaluateAll((all) => all.map((x) => (x as HTMLCanvasElement).toDataURL("image/png")));
  urls.forEach((u, i) => writeFileSync(`${process.env.SHOTS}/${name}-${i + 1}.png`, Buffer.from(u.split(",")[1]!, "base64")));
}

/** أبعاد ملفّ PNG من ترويسته. */
const size = (b: Buffer) => { expect(b.subarray(1, 4).toString("latin1")).toBe("PNG"); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
/** مشاركةٌ وهميّة على الجهاز: تُسجّل ما شُورك. */
const fakeShare = (page: Page, how: "ok" | "abort" | "none") => page.addInitScript((mode) => {
  const w = window as unknown as { shared: { name: string; type: string; size: number; tapped: boolean }[][] };
  w.shared = [];
  Object.defineProperty(navigator, "canShare", { value: mode === "none" ? undefined : () => true, configurable: true });
  Object.defineProperty(navigator, "share", { value: mode === "none" ? undefined : async ({ files }: { files: File[] }) => {
    if (mode === "abort") throw new DOMException("closed", "AbortError");
    w.shared.push(files.map((f) => ({ name: f.name, type: f.type, size: f.size, tapped: navigator.userActivation.isActive })));
  }, configurable: true });
}, how);
const shared = (page: Page) => page.evaluate(() => (window as unknown as { shared: { name: string; type: string; size: number; tapped: boolean }[][] }).shared);

test.beforeEach(({ page }) => page.setViewportSize({ width: 360, height: 780 }));

test("المدير: يرى اليوم وينشره، والشهر بصفحتيه وأهدافه، ويحفظ صورتيه", async ({ page }) => {
  const posts = await open(page);
  await ready(page, 1);
  const day = sheet(page).first();
  for (const text of ["136", "جزءاً من القرآن", "▲ 15 جزءاً عن برنامج الحصاد السابق", "السبت 17 رجب 1448", "17 من 20 حافظاً", "معذور 2", "3.0", "2,720", "سُرِدت في يومٍ واحد", "خطآن فأقل في الجزء", "أكثر من خطأين إلى 10 في الجزء", "غير متقن", "أكثر من 10 أخطاء في الجزء"]) await expect(day).toHaveAttribute("aria-label", new RegExp(text.replace(".", "\\.")));
  expect((await day.boundingBox())!.width).toBe(360);
  expect(await fits(page)).toBe(true);
  await shot(page, "report-day");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/report-page.png`, fullPage: true });
  await page.getByRole("button", { name: "نشر", exact: true }).click();
  await expect.poll(() => posts).toEqual([{ id: "d1", kind: "day", publish: true }]);

  await page.getByRole("button", { name: "الشهري" }).click();
  await ready(page, 2);
  await expect(page.getByRole("combobox")).toHaveValue("1448-06"); // آخر شهرٍ اكتمل
  await expect(sheet(page).first()).toHaveAttribute("aria-label", /1,240.*▲ 12% عن الشهر السابق.*206.*9,860.*91%.*جمادى 2.*430، أجزاء سُرِدت/);
  await expect(sheet(page).last()).toHaveAttribute("aria-label", /نتائج الاختبارات.*71 اختباراً.*خطآن فأقل في الجزء.*غير متقن.*أهداف رجب.*حتى 17 رجب.*760 من 1,300/);
  for (const x of await sheet(page).all()) await expect(x).toHaveAttribute("aria-label", /جمعية تعلّم للقرآن وعلومه – فرع المدينة المنورة، حلقات مسجد البراك/);
  await shot(page, "report-month");
  const files: Download[] = [];
  page.on("download", (d) => files.push(d));
  await page.getByRole("button", { name: "حفظ صورة", exact: true }).click();
  await expect.poll(() => files.map((f) => f.suggestedFilename())).toEqual(["albarrak-month-1448-06-1.png", "albarrak-month-1448-06-2.png"]);
  for (const [i, f] of files.entries()) {
    expect(size(readFileSync(await f.path()))).toEqual([1080, 1920]);
    if (process.env.SHOTS) await f.saveAs(`${process.env.SHOTS}/export-month-${i + 1}.png`);
  }
  await expect(page.getByRole("button", { name: /PDF/ })).toHaveCount(0);

  await page.getByRole("button", { name: "أهداف رجب 1448" }).click();
  await page.getByRole("textbox", { name: "طلاب جدد" }).fill("");
  await page.getByRole("button", { name: "حفظ الأهداف" }).click();
  await expect.poll(() => posts.at(-1)).toEqual({ id: "1448-06", goals: { faces: 1300, exams: 70, students: 0 } });
  await expect(page.getByRole("status")).toHaveText("حُفظت الأهداف.");
});

test("غير الإدارة: يقرأ المنشور ويصدّره، بلا أزرار نشرٍ ولا أهداف", async ({ page }) => {
  await open(page, { roles: ["GUARDIAN"], list: { manage: { day: false, month: false }, days: [{ ...DAYS[0], published: true }], months: [] } });
  await ready(page, 1);
  await expect(page.getByTestId("publish")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "حفظ صورة", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "الشهري" }).click();
  await expect(page.getByText("لا تقرير هنا بعد.")).toBeVisible();
});

test("لم يُنشر شيء: رسالةٌ واحدة لغير الإدارة", async ({ page }) => {
  await open(page, { roles: ["STUDENT"], list: { manage: { day: false, month: false }, days: [], months: [] } });
  await expect(page.getByText("لم يُنشر تقرير بعد.")).toBeVisible();
});

test("القلّة والأصفار وأوّل شهر: ما لا بيانات له يختفي، ولا مقارنة", async ({ page }) => {
  await open(page, {
    day: { ...DAY, juz: 0, change: null, attendance: { attended: 0, apologised: 1, absent: 1 }, mastery: null, errorsPerJuz: null, listeners: 0, faces: 0 },
    month: { ...MONTH, newFaces: 0, change: null, reviewFaces: null, attendance: null, trend: [{ date: MONTH.date, faces: 0 }], khatm: 0, stages: 0, gifts: 0, juz: null, exams: null, goals: null },
  });
  await ready(page, 1);
  for (const gone of ["عن برنامج الحصاد السابق", "مستوى الإتقان", "أخطاء في الجزء"]) await expect(sheet(page)).not.toHaveAttribute("aria-label", new RegExp(gone));
  await shot(page, "report-day-few");
  await page.getByRole("button", { name: "الشهري" }).click();
  await ready(page, 1); // لا صفحة ثانية بلا قسم
  await expect(sheet(page)).toHaveAttribute("aria-label", /أوجه جديدة|وجه جديد/);
  await expect(sheet(page)).not.toHaveAttribute("aria-label", /عن الشهر السابق|الحفظ في|رُوجع/);
  await shot(page, "report-month-few");
});

test("تقريرٌ نُشر قبل جمع البرامج يبقى كما نُشر", async ({ page }) => {
  await open(page, { month: { ...MONTH, juz: undefined, muddakir: { huffaz: 20, days: 4, juz: 430, errorsPerJuz: 3.2 } } });
  await page.getByRole("button", { name: "الشهري" }).click();
  await ready(page, 2);
  await expect(sheet(page).last()).toHaveAttribute("aria-label", /اختبارات الأحزاب.*71 اختباراً.*مُدَّكِر.*20 حافظاً.*430/);
  await expect(sheet(page).first()).not.toHaveAttribute("aria-label", /أجزاء سُرِدت/);
});

test("حفّاظٌ كثيرون: كلّ مربّعٍ داخل بطاقته", async ({ page }) => {
  await open(page, { day: { ...DAY, juz: 1204.5, change: -8, attendance: { attended: 131, apologised: 9, absent: 7 }, mastery: { excellent: 60, pass: 50, fail: 11, short: 10 } } });
  await ready(page, 1);
  await expect(sheet(page)).toHaveAttribute("aria-label", /1,204\.5.*▼ 8 أجزاء.*131 من 147 حافظاً.*لم يكمل المقدار/);
  await shot(page, "report-day-many");
});

const poster = (page: Page) => page.getByTestId("poster-sheet");
async function posterShot(page: Page, name: string) {
  await expect(poster(page)).toHaveAttribute("data-ready", "true");
  if (!process.env.SHOTS) return;
  const { writeFileSync } = await import("node:fs");
  writeFileSync(`${process.env.SHOTS}/${name}.png`, Buffer.from((await poster(page).evaluate((x) => (x as HTMLCanvasElement).toDataURL("image/png"))).split(",")[1]!, "base64"));
}

test("صورة النشر: الأرقام ورقم التواصل، وتُحفظ 1080×1920", async ({ page }) => {
  await open(page, { contact: "966500000000" });
  await posterShot(page, "poster");
  await expect(poster(page)).toHaveAttribute("aria-label", /برنامج الحصاد · 17 رجب 1448.*136.*جزءاً من القرآن.*سُرِدت في يومٍ واحد.*17، حافظاً.*68، مسمِّعاً.*2,720، وجهاً.*7، مميز.*9، ناجح.*8، أجزاء لكل حافظ.*للتسجيل.*050 000 0000.*اتصال أو واتساب/);
  await expect(page.getByText("أضف رقم التواصل")).toHaveCount(0);
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByTestId("poster").getByRole("button", { name: "حفظ صورة" }).click()]);
  expect(file.suggestedFilename()).toBe("albarrak-harvest-2026-12-26.png");
  expect(size(readFileSync(await file.path()))).toEqual([1080, 1920]);
  expect(await fits(page)).toBe(true);
});

test("صورة النشر بلا رقم: يختفي المربّع، ويُذكَّر به المدير وحده", async ({ page }) => {
  await open(page, { day: { ...DAY, mastery: null } });
  await posterShot(page, "poster-few");
  await expect(poster(page)).not.toHaveAttribute("aria-label", /للتسجيل|واتساب|مميز|لكل حافظ/);
  await expect(page.getByText("أضف رقم التواصل من الإعدادات")).toBeVisible();
});

for (const locale of ["en", "ru"])
  test(`${locale}: صورة النشر بلا حرفٍ عربيّ`, async ({ page }) => {
    await open(page, { locale, contact: "966500000000" });
    await posterShot(page, `poster-${locale}`);
    await expect(poster(page)).not.toHaveAttribute("aria-label", /[ء-ي]/);
  });

for (const [locale, name] of [["en", "Monthly"], ["ru", "За месяц"]] as const)
  test(`${locale}: بلا حرفٍ عربيّ على التقرير، واتّجاهه من اليسار`, async ({ page }) => {
    await open(page, { locale });
    await ready(page, 1);
    await shot(page, `report-day-${locale}`);
    await expect(sheet(page)).not.toHaveAttribute("aria-label", /[ء-ي]/);
    await page.getByRole("button", { name }).click();
    await ready(page, 2);
    await shot(page, `report-month-${locale}`);
    for (const x of await sheet(page).all()) await expect(x).not.toHaveAttribute("aria-label", /[ء-ي]/);
    expect(await fits(page)).toBe(true);
  });

test("حدود المستويات من إعدادات النقاط", async ({ page }) => {
  await open(page, { limits: { excellent: 1, pass: 4 } });
  await ready(page, 1);
  await expect(sheet(page)).toHaveAttribute("aria-label", /خطأ واحد فأقل في الجزء.*أكثر من خطأ واحد إلى 4 في الجزء.*أكثر من 4 أخطاء في الجزء/);
  await expect(sheet(page)).not.toHaveAttribute("aria-label", /يحتاج إلى مراجعة/);
});

test("المشاركة: صورتا الشهر معاً، وإغلاق اللائحة لا يُعدّ خطأ", async ({ page, context }) => {
  await fakeShare(page, "ok");
  await open(page);
  await page.getByRole("button", { name: "الشهري" }).click();
  await ready(page, 2);
  await page.getByRole("button", { name: "مشاركة", exact: true }).click();
  await expect.poll(async () => (await shared(page)).length).toBe(1);
  const [files] = await shared(page);
  expect(files!.map((f) => [f.name, f.type, f.tapped, f.size > 50_000])).toEqual([["albarrak-month-1448-06-1.png", "image/png", true, true], ["albarrak-month-1448-06-2.png", "image/png", true, true]]);
  const other = await context.newPage();
  await fakeShare(other, "abort");
  await open(other);
  await ready(other, 1);
  await other.getByRole("button", { name: "مشاركة", exact: true }).click();
  await expect(other.getByRole("button", { name: "مشاركة", exact: true })).toBeEnabled();
  await expect(other.getByRole("alert").filter({ hasText: /./ })).toHaveCount(0);
});

test("متصفّحٌ بلا مشاركة: تُحفظ الصورة ويُقال ذلك", async ({ page }) => {
  await fakeShare(page, "none");
  await open(page);
  await ready(page, 1);
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "مشاركة", exact: true }).click()]);
  expect(file.suggestedFilename()).toBe("albarrak-day-2026-12-26.png");
  expect(size(readFileSync(await file.path()))).toEqual([1080, 1920]);
  if (process.env.SHOTS) await file.saveAs(`${process.env.SHOTS}/export-day.png`);
  await expect(page.getByRole("status")).toContainText("فحُفظت الصورة لديك");
});

test.describe("آيفون", () => {
  test.use({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" });
  test("«حفظ صورة» يفتح لائحة النظام، ومنها إلى معرض الصور", async ({ page }) => {
    await fakeShare(page, "ok");
    await open(page);
    await ready(page, 1);
    await page.getByRole("button", { name: "حفظ صورة", exact: true }).click();
    await expect.poll(async () => (await shared(page)).flat().map((f) => f.name)).toEqual(["albarrak-day-2026-12-26.png"]);
    await expect(page.getByRole("status")).toContainText("حفظ الصورة");
  });
});
