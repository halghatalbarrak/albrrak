/** استعراض الحلقة خلال مدّة: جدول الحضور في عرض الجوال، والإنجاز. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const TODAY = "2026-05-13"; // الأربعاء
const daysBack = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.parse(TODAY) - i * 86_400_000)).filter((d) => d.getUTCDay() <= 4).map((d) => d.toISOString().slice(0, 10));
const rate = (done: number, of: number) => ({ done, of, pct: of ? Math.round((done / of) * 100) : null });
const CYCLE = ["PRESENT", "PRESENT", "PRESENT", "LATE", "PRESENT", "ABSENT_UNEXCUSED", "PRESENT", "ABSENT_EXCUSED", "PRESENT", "LEFT_NO_PERMISSION", "PRESENT"];
function period(n: number, students = 20) {
  const days = daysBack(n);
  return {
    circles: [{ id: "c1", name: "حلقة تجريبية 1" }, { id: "c2", name: "حلقة تجريبية 2" }], circleId: "c1", today: TODAY, days,
    students: Array.from({ length: students }, (_, k) => {
      const marks = days.map((_, i) => (i === 2 ? null : CYCLE[(i * 3 + k) % CYCLE.length]!)); // ثالث الأيّام لم يُرصد لأحد
      const done = marks.filter((x) => x === "PRESENT" || x === "LATE").length, of = marks.filter(Boolean).length;
      return { id: `s${k + 1}`, name: `طالب${k + 1} بن محمد بن عبدالله التجريبي`, marks, attendance: rate(done, of), hifz: rate(of - k, of), tarseekh: k === 1 ? rate(0, 0) : rate(Math.max(0, 5 + k - 3), of), murajaah: rate(3, of) };
    }),
  };
}
const SPAN = { week: 7, month: 30, quarter: 90 };

async function open(page: Page, query = "", locale = "ar"): Promise<string[]> {
  const calls: string[] = [];
  await page.setViewportSize({ width: 360, height: 780 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", roles: ["TEACHER"], muddakirStaff: [] } }));
  await page.route("**/api/attendance/period**", (r) => {
    const q = new URL(r.request().url()).searchParams;
    calls.push(`${q.get("circle")}|${q.get("period")}`);
    return r.fulfill({ json: { ...period(SPAN[q.get("period") as keyof typeof SPAN]), circleId: q.get("circle") || "c1" } });
  });
  await page.goto(`/admin/attendance/period${query}`);
  return calls;
}
const grid = (page: Page) => page.getByTestId("period-grid");
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= 360);

test("الشهر كاملاً في شاشة الجوال: اليوم بجانب الأسماء، والعلامات والمجاميع", async ({ page }) => {
  const calls = await open(page);
  await expect(grid(page)).toBeVisible({ timeout: 10_000 });
  expect(calls).toEqual(["|month"]);
  await page.evaluate(() => document.fonts.ready);
  const box = await grid(page).evaluate((el) => {
    const wrap = el.parentElement!, heads = [...el.querySelectorAll("thead tr:nth-child(2) th")].map((x) => x.getBoundingClientRect());
    const name = el.querySelector("thead th")!.getBoundingClientRect();
    return { scroll: wrap.scrollWidth - wrap.clientWidth, todayByNames: Math.abs(heads[0]!.right - name.left) < 1.5, older: heads.every((h, i) => !i || h.left < heads[i - 1]!.left) };
  });
  expect(box).toEqual({ scroll: 0, todayByNames: true, older: true });
  expect(await fits(page)).toBe(true);
  await expect(grid(page).locator('th[aria-current="date"]')).toHaveCount(1);

  const { students } = period(30);
  const row = page.getByTestId("period-row").first();
  await expect(row.locator("td").last()).toHaveText(String(students[0]!.attendance.done));
  await expect(row.locator("td").nth(2).getByRole("img")).toHaveText(""); // غير مرصود: فارغ
  await expect(row.getByRole("img", { name: /: غائب$/ }).first()).toHaveText("✕");
  await expect(row.getByRole("img", { name: /: مستأذن$/ }).first()).toHaveText("ع");
  const foot = page.getByTestId("period-foot").locator("td");
  await expect(foot.first()).toHaveText(String(students.filter((x) => ["PRESENT", "LATE"].includes(x.marks[0]!)).length));
  await expect(foot.nth(2)).toHaveText("");
  const done = students.reduce((a, x) => a + x.attendance.done, 0), of = students.reduce((a, x) => a + x.attendance.of, 0);
  await expect(page.getByTestId("period-total")).toContainText(`الحضور ${done} من ${of}`);
  await expect(page.getByTestId("period-total")).toContainText(`${Math.round((done / of) * 100)}%`);
});

test("الضغط على اليوم: أسماء الحاضرين والغائبين، والتنقّل بين الأيّام؛ والطالب يفتح تقريره", async ({ page }) => {
  await open(page);
  await grid(page).locator("thead button").first().click({ timeout: 10_000 });
  const dialog = page.getByRole("dialog");
  const absent = period(30).students.filter((x) => x.marks[0] === "ABSENT_UNEXCUSED");
  await expect(dialog.getByTestId("day-ABSENT").getByRole("listitem")).toHaveCount(absent.length);
  await expect(dialog.getByTestId("day-ABSENT")).toContainText(absent[0]!.name);
  await expect(dialog.getByRole("button", { name: "اليوم التالي" })).toBeDisabled();
  await dialog.getByRole("button", { name: "اليوم السابق" }).click();
  await dialog.getByRole("button", { name: "اليوم السابق" }).click();
  await expect(dialog.getByTestId("day-NONE").getByRole("listitem")).toHaveCount(20);
  await dialog.getByRole("button", { name: "إغلاق" }).last().click();
  await page.getByTestId("period-row").first().getByRole("link").click();
  await expect(page).toHaveURL(/\/admin\/report\?student=s1$/);
  await page.goBack();
  await expect(grid(page)).toBeVisible();
});

test("3 أشهر: تمريرٌ أفقيّ وعمود الأسماء ثابت؛ والاختيار يبقى في الرابط", async ({ page }) => {
  const calls = await open(page);
  await page.getByRole("button", { name: "3 أشهر" }).click({ timeout: 10_000 });
  await page.getByLabel("الحلقة", { exact: true }).selectOption("c2");
  await expect.poll(() => calls.at(-1)).toBe("c2|quarter");
  await expect(page).toHaveURL(/circle=c2&period=quarter/);
  await expect.poll(() => grid(page).locator("thead tr:nth-child(2) th").count()).toBe(daysBack(90).length);
  const name = grid(page).locator("tbody th").first();
  const before = await name.boundingBox();
  const moved = await grid(page).evaluate((el) => { el.parentElement!.scrollLeft = -400; return el.parentElement!.scrollLeft; });
  expect(moved).toBeLessThan(-300);
  expect(await name.boundingBox()).toEqual(before);
  expect(await fits(page)).toBe(true);
  await page.reload();
  await expect(page.getByRole("button", { name: "3 أشهر" })).toHaveAttribute("aria-pressed", "true", { timeout: 10_000 });
});

test("الإنجاز: الأقلّ من 60% أحمر، والترتيب بالضغط على العمود", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: "الإنجاز" }).click({ timeout: 10_000 });
  const table = page.getByTestId("period-done");
  await expect(table.locator("tbody tr")).toHaveCount(20);
  const [low, danger] = await Promise.all([
    table.locator("tbody tr").first().locator("td").nth(3).locator("b").evaluate((el) => getComputedStyle(el).color),
    page.evaluate(() => { const i = document.createElement("i"); i.style.color = "var(--color-danger)"; document.body.append(i); return getComputedStyle(i).color; }),
  ]);
  expect(low).toBe(danger);
  const values = async (col: number) => (await table.locator(`tbody tr td:nth-child(${col}) b`).allInnerTexts()).map((x) => (x === "—" ? null : parseInt(x)));
  await table.getByRole("button", { name: "رتّب حسب الترسيخ" }).click();
  const down = await values(4);
  expect(down.at(-1)).toBeNull(); // من لا نسبة له آخراً
  expect(down.slice(0, -1)).toEqual([...down.slice(0, -1)].sort((a, b) => b! - a!));
  await table.getByRole("button", { name: "رتّب حسب الترسيخ" }).click();
  expect((await values(4))[0]).toBe(Math.min(...down.slice(0, -1).map((x) => x!)));
  await expect(table.locator('th[aria-sort="ascending"]')).toHaveCount(1);
  expect(await fits(page)).toBe(true);
});

for (const [locale, title] of [["en", "Circle review"], ["ru", "Обзор кружка"]] as const) {
  test(`بلغة ${locale} على 360px: التبويبان بلا فيضان`, async ({ page }) => {
    await open(page, "", locale);
    await expect(page.getByRole("heading", { name: title })).toBeVisible({ timeout: 10_000 });
    await expect(grid(page)).toBeVisible();
    expect(await grid(page).evaluate((el) => el.parentElement!.scrollWidth - el.parentElement!.clientWidth)).toBe(0);
    await page.getByRole("tab").nth(-1).click();
    await expect(page.getByTestId("period-done")).toBeVisible();
    expect(await fits(page)).toBe(true);
  });
}
