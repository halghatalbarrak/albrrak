/** تقرير مسيرة الطالب: القائمة والبحث، وملفٌّ واحدٌ يُفتح ويُحمَّل عند فتحه، والشهر. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const STUDENTS = [
  { id: "s1", name: "طالب تجريبي أول", circleId: "c1", circleName: "حلقة تجريبية ١" },
  { id: "s2", name: "طالب تجريبي ثانٍ", circleId: "c1", circleName: "حلقة تجريبية ١" },
  { id: "s3", name: "طالب تجريبي ثالث", circleId: "c2", circleName: "حلقة تجريبية ٢" },
];
const PROFILE = {
  joinedOn: "2026-02-01", circleName: "حلقة تجريبية ١", teachers: ["معلّم تجريبي"], program: "MARAQI", trackName: null, position: { surah: 2, ayah: 141 }, lesson: null, points: 120,
  notes: [{ id: "n1", on: "2026-05-11", category: "BEHAVIOR", body: "ملاحظة تجريبية", author: "معلّم تجريبي" }],
  badges: [], hasad: [{ id: "h1", on: "2026-05-01", label: "الحزب ١", result: "PASS", decision: null, errors: 2 }],
  khatm: { kind: "DATE", date: "2028-05-24", remainingUnits: 300, regularityPct: 90, holidaysThrough: null },
};
const empty = { holiday: null, attendance: null, lateMinutes: null as number | null, note: null, deferred: false, lesson: null, tarseekh: null, tarseekhGrade: null as string | null, murajaah: null, murajaahGrade: null as string | null, errors: 0 };
const MONTH = {
  first: "2026-04-18", prev: "2026-04-17", next: null as string | null,
  days: [
    { ...empty, date: "2026-05-14" },
    { ...empty, date: "2026-05-11", attendance: "LATE", lateMinutes: 10, tarseekh: false, errors: 1 },
    { ...empty, date: "2026-05-10", attendance: "PRESENT", lesson: { mastered: true, range: [2, 1, 2, 5], attempts: 2, name: null }, tarseekh: true, tarseekhGrade: "EXCELLENT", murajaah: { done: true, count: 3 }, murajaahGrade: "WEAK" },
  ],
  summary: { present: 1, late: 1, absent: 0, excused: 0, left: 0, unrecorded: 1, mastered: 1, notMastered: 0, tarseekh: 1, murajaah: 1, points: 15 },
};

async function open(page: Page, { roles = ["TEACHER"], locale = "ar" } = {}): Promise<string[]> {
  const calls: string[] = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", roles, muddakirStaff: [] } }));
  await page.route("**/api/student-journey", (r) => r.fulfill({ json: { students: STUDENTS } }));
  await page.route("**/api/students/*/journey**", (r) => {
    const url = new URL(r.request().url());
    calls.push(url.pathname.split("/")[3] + url.search);
    const month = url.searchParams.get("month");
    return r.fulfill({ json: month === null ? PROFILE : month === "2026-04-17" ? { ...MONTH, first: "2026-03-20", prev: "2026-03-19", next: "2026-04-18", days: [] } : MONTH });
  });
  await page.goto("/admin/report");
  await expect(page.getByTestId("journey-student")).toHaveCount(3, { timeout: 15_000 });
  return calls;
}
const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("الأسماء والبحث والتصفية، ولا يُحمَّل ملفٌّ قبل فتحه، ولا يُفتح إلا واحد", async ({ page }) => {
  const calls = await open(page);
  const rows = page.getByTestId("journey-student");
  expect(calls).toEqual([]);
  await page.getByRole("searchbox").fill("ثالث");
  await expect(rows).toHaveCount(1);
  await page.getByRole("searchbox").fill("");
  await page.getByRole("combobox", { name: "الحلقة" }).selectOption("c1");
  await expect(rows).toHaveCount(2);

  await rows.nth(0).getByRole("button").first().click();
  await expect(page.getByTestId("student-month")).toBeVisible();
  expect([...new Set(calls)].sort()).toEqual(["s1", "s1?month="]);
  await rows.nth(1).getByRole("button").first().click();
  await expect(page.getByTestId("student-file")).toHaveCount(1);
  await expect(rows.nth(0).getByRole("button").first()).toHaveAttribute("aria-expanded", "false");
  await rows.nth(1).getByRole("button").first().click();
  await expect(page.getByTestId("student-file")).toHaveCount(0);
});

test("الملفّ والشهر: المحفوظ يظهر، والناقص «غير مسجّل»، والتنقّل بين الشهور", async ({ page }) => {
  await open(page);
  await page.getByTestId("journey-student").first().getByRole("button").first().click();
  const file = page.getByTestId("student-file");
  await expect(file).toContainText("تاريخ تسجيله في المنصة");
  await expect(file).toContainText("البقرة، آية ١٤١");
  await expect(file.locator("dl div", { hasText: "المسار" })).toContainText("غير مسجّل");
  await expect(file.getByText("رقم الهوية")).toHaveCount(0); // للأدمن وحده
  const days = page.getByTestId("journey-day");
  await expect(days).toHaveCount(3);
  await expect(days.nth(0).getByText("غير مسجّل")).toHaveCount(4);
  await expect(days.nth(1)).toContainText("أخطاء الترسيخ والمراجعة: ١");
  await expect(days.nth(2)).toContainText("تمّت (٣)");
  await expect(days.nth(1)).toContainText("متأخّر ١٠ د");
  await expect(days.nth(2).getByText("ممتاز")).toBeVisible();
  await expect(days.nth(2).getByText("ضعيف")).toBeVisible();
  await expect(page.getByRole("button", { name: "الشهر التالي" })).toBeDisabled();
  expect(await wide(page)).toBeLessThanOrEqual(0);

  await page.getByRole("button", { name: "الشهر السابق" }).click();
  await expect(page.getByText("لا أيام حلقة في هذا الشهر.")).toBeVisible();
  await page.getByRole("button", { name: "الشهر التالي" }).click();
  await expect(days).toHaveCount(3);
});

test("رقم الهويّة للأدمن: مخفيٌّ حتى يضغط «إظهار»", async ({ page }) => {
  await open(page, { roles: ["SUPER_ADMIN"] });
  await page.route("**/api/students/s1/reveal-id", (r) => r.fulfill({ json: { nationalId: "1000000008" } }));
  await page.getByTestId("journey-student").first().getByRole("button").first().click();
  await expect(page.getByTestId("student-file")).toContainText("مخفي");
  await expect(page.getByText("1000000008")).toHaveCount(0);
  await page.getByRole("button", { name: "إظهار" }).click();
  await expect(page.getByText("1000000008")).toBeVisible();
});

for (const locale of ["en", "ru"]) {
  test(`${locale}: بلا تمريرٍ أفقيّ ولا نصٍّ عربيٍّ في العناوين`, async ({ page }) => {
    await open(page, { locale });
    await page.getByTestId("journey-student").first().getByRole("button").first().click();
    await expect(page.getByTestId("journey-day")).toHaveCount(3);
    const labels = await page.getByTestId("student-file").locator("h2, dt, [data-testid=month-summary] span").allTextContents();
    expect(labels.filter((x) => /[\u0600-\u06FF]/.test(x))).toEqual([]);
    expect(await wide(page)).toBeLessThanOrEqual(0);
  });
}
