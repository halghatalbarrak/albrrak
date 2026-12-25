/** تقرير مسيرة الطالب: القائمة والبحث، وملفٌّ واحدٌ يُفتح ويُحمَّل عند فتحه، والشهر. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const STUDENTS = [
  { id: "s1", name: "طالب تجريبي أول", circleId: "c1", circleName: "حلقة تجريبية 1" },
  { id: "s2", name: "طالب تجريبي ثانٍ", circleId: "c1", circleName: "حلقة تجريبية 1" },
  { id: "s3", name: "طالب تجريبي ثالث", circleId: "c2", circleName: "حلقة تجريبية 2" },
];
const PROFILE = {
  joinedOn: "2026-02-01", circleName: "حلقة تجريبية 1", teachers: ["معلّم تجريبي"], program: "MARAQI", trackName: null, position: { surah: 2, ayah: 141 }, lesson: null, points: 120,
  notes: [{ id: "n1", on: "2026-05-11", category: "BEHAVIOR", body: "ملاحظة تجريبية", author: "معلّم تجريبي" }],
  badges: [], followUps: [{ id: "f1", on: "2026-05-03", by: "مشرف تجريبي", note: "اتّصلنا بوليّه", reasons: ["ABSENT_CONSECUTIVE"] }], hasad: [{ id: "h1", on: "2026-05-01", label: "الحزب 1", result: "PASS", decision: null, errors: 2 }],
  khatm: { kind: "DATE", date: "2028-05-24", remainingUnits: 300, previousDate: null, donePct: 40, holidaysThrough: null },
};
const empty = { attendance: null, lateMinutes: null as number | null, note: null, deferred: false, lesson: null, tarseekh: null, tarseekhGrade: null as string | null, murajaah: null, murajaahGrade: null as string | null, errors: 0 };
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

test("الأسماء والبحث والتصفية، ولا يُحمَّل ملفٌّ قبل فتحه، والرجوع إلى القائمة نفسها", async ({ page }) => {
  const calls = await open(page);
  const rows = page.getByTestId("journey-student");
  expect(calls).toEqual([]);
  await page.getByRole("searchbox").fill("ثالث");
  await expect(rows).toHaveCount(1);
  await page.getByRole("searchbox").fill("");
  await page.getByRole("combobox", { name: "الحلقة" }).selectOption("c1");
  await expect(rows).toHaveCount(2);

  // الملفّ صفحةٌ كاملةٌ باسم الطالب، والرجوع يُبقي التصفية.
  await rows.nth(0).click();
  await expect(page.getByTestId("student-month")).toBeVisible();
  expect([...new Set(calls)].sort()).toEqual(["s1", "s1?month="]);
  await expect(page.getByTestId("student-page").getByRole("heading", { level: 2 }).first()).toHaveText("طالب تجريبي أول");
  await expect(page.getByTestId("journey-list")).toBeHidden();
  await page.getByRole("button", { name: "رجوع" }).click();
  await expect(page.getByTestId("student-file")).toHaveCount(0);
  await expect(rows).toHaveCount(2);
});

test("الملفّ والشهر: المحفوظ يظهر، والناقص «غير مسجّل»، والتنقّل بين الشهور", async ({ page }) => {
  await open(page);
  await page.getByTestId("journey-student").first().click();
  const file = page.getByTestId("student-file");
  await expect(file).toContainText("تاريخ تسجيله في المنصة");
  await expect(file).toContainText("البقرة، آية 141");
  await expect(file.getByTestId("follow-ups")).toContainText("اتّصلنا بوليّه");
  await expect(file.getByTestId("follow-ups")).toContainText("بواسطة مشرف تجريبي");
  await expect(file.locator("dl div", { hasText: "المسار" })).toContainText("غير مسجّل");
  await expect(file.getByText("رقم الهوية")).toHaveCount(0); // للأدمن وحده
  const days = page.getByTestId("journey-day");
  await expect(days).toHaveCount(3);
  await expect(days.nth(0).getByRole("img", { name: "غير مسجّل" })).toHaveCount(4);
  await expect(days.nth(1).getByRole("cell")).toHaveText(["متأخّر", "—", "✗", "—"]);
  await expect(days.nth(2).getByRole("cell")).toHaveText(["حاضر", "✓", "✓", "3"]); // رقم المراجعة كما هو
  // التفاصيل تحت اليوم عند الضغط، ويومٌ واحدٌ يُفتح.
  await days.nth(1).getByRole("button").click();
  await expect(page.getByTestId("journey-details")).toContainText("أخطاء الترسيخ والمراجعة: 1");
  await expect(page.getByTestId("journey-details")).toContainText("متأخّر 10 د");
  await days.nth(2).getByRole("button").click();
  await expect(page.getByTestId("journey-details")).toHaveCount(1);
  await expect(page.getByTestId("journey-details")).toContainText("درجة الترسيخ: ممتاز");
  await expect(page.getByTestId("journey-details")).toContainText("درجة المراجعة: ضعيف");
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
  await page.getByTestId("journey-student").first().click();
  await expect(page.getByTestId("student-file")).toContainText("مخفي");
  await expect(page.getByText("1000000008")).toHaveCount(0);
  await page.getByRole("button", { name: "إظهار" }).click();
  await expect(page.getByText("1000000008")).toBeVisible();
});

for (const locale of ["en", "ru"]) {
  test(`${locale}: بلا تمريرٍ أفقيّ ولا نصٍّ عربيٍّ في العناوين`, async ({ page }) => {
    await open(page, { locale });
    await page.getByTestId("journey-student").first().click();
    await expect(page.getByTestId("journey-day")).toHaveCount(3);
    const labels = await page.getByTestId("student-file").locator("h2, dt, thead th, [data-testid=month-summary] span").allTextContents();
    expect(labels.filter((x) => /[\u0600-\u06FF]/.test(x))).toEqual([]);
    expect(await wide(page)).toBeLessThanOrEqual(0);
  });
}

// ── السجلّ نفسه عند الطالب ووليّه، على ٣٦٠px بثلاث لغات ──
const ATT = { PRESENT: "حاضر", LATE: "متأخّر", LEFT_EARLY: "خرج مبكّراً", PRE_EXCUSED: "مستأذن", ABSENT_EXCUSED: "غائب بعذر", ABSENT_UNEXCUSED: "غائب", LEFT_NO_PERMISSION: "خرج بلا إذن" };
const RECORD = {
  first: "2026-04-18", prev: "2026-04-17", next: null,
  days: ["2026-05-14", "2026-05-13", "2026-05-12", "2026-05-11", "2026-05-10", "2026-05-07", "2026-05-06"].map((date, i) => ({
    ...empty, date, attendance: Object.keys(ATT)[i], tarseekh: i % 2 === 0, murajaah: { done: true, count: 12 + i }, lesson: { mastered: true, range: [2, 1, 2, 5], attempts: null, name: null },
  })),
  summary: { ...MONTH.summary, present: 2, late: 1, absent: 1, excused: 2, left: 1, unrecorded: 0, tarseekh: 4, murajaah: 7 },
};
const VIEWS = [
  { who: "الطالب", url: "/me", api: "**/api/me/record**", roles: ["STUDENT"], student: { id: "s1", state: "IN_MARAQI" } },
  { who: "وليّ الأمر", url: "/guardian", api: "**/api/guardian/children/s1/record**", roles: ["GUARDIAN"], student: null },
  { who: "المعلّم", url: "/admin/report", api: "**/api/students/s1/journey?month=", roles: ["TEACHER"], student: null },
];
for (const v of VIEWS) for (const locale of ["ar", "en", "ru"]) {
  test(`السجلّ عند ${v.who} على 360px (${locale})`, async ({ page }) => {
    await open(page, { roles: ["TEACHER"], locale });
    await page.setViewportSize({ width: 360, height: 780 });
    await page.route("**/api/me", (r) => r.fulfill({ json: { userId: "u1", name: "مستخدم تجريبي", roles: v.roles, muddakirStaff: [], isMuddakirHafiz: false, student: v.student } }));
    await page.route("**/api/me/session", (r) => r.fulfill({ json: { hasStudent: true, program: null, state: "IN_QAIDAH" } }));
    await page.route("**/api/guardian/children", (r) => r.fulfill({ json: { children: [{ studentId: "s1", name: "طالب تجريبي أول", programName: null, attendance: { status: null }, session: null, points: 0, todayPoints: 0, weekPoints: 0, nextStationLabel: null, khatmEstimate: null }], pendingEventsCount: 0, pendingMarketCount: 0 } }));
    await page.route("**/api/guardian/children/s1", (r) => r.fulfill({ json: { studentId: "s1", name: "طالب تجريبي أول", history: [], circleAvgRate: 0.8, presentCount: 0, absentCount: 0, totalDays: 0 } }));
    await page.route(v.api, (r) => r.fulfill({ json: RECORD }));
    await page.goto(v.url);
    if (v.url === "/admin/report") await page.getByTestId("journey-student").first().click();

    const record = page.getByTestId("student-month");
    const days = record.getByTestId("journey-day");
    await expect(days).toHaveCount(7, { timeout: 15_000 });
    await expect(record.getByTestId("journey-week")).toHaveCount(2);
    await expect(record.getByTestId("month-summary").locator("b")).toHaveText([{ ar: "3 من 7", en: "3 of 7", ru: "3 из 7" }[locale]!, "4", "7"]);
    if (locale === "ar") for (const [i, name] of Object.values(ATT).entries()) await expect(days.nth(i).getByRole("cell").first()).toHaveText(name);
    else expect((await record.getByRole("columnheader").allTextContents()).concat(await days.nth(6).allTextContents()).filter((x) => /[\u0600-\u06FF]/.test(x))).toEqual([]);
    await expect(days.nth(0).getByRole("cell").last()).toHaveText("12");

    // لا يفيض شيءٌ عن السجلّ ولا يعلو نصٌّ نصّاً، والخطّ واحد.
    await page.evaluate(() => document.fonts.ready);
    expect(await wide(page)).toBeLessThanOrEqual(0);
    const bad = await record.locator("table").evaluate((table) => [...table.querySelectorAll("th, td")].filter((c) => {
      const range = document.createRange(); range.selectNodeContents(c);
      const own = c.getBoundingClientRect();
      return [...range.getClientRects()].some((r) => r.left < own.left - 1 || r.right > own.right + 1);
    }).map((c) => c.textContent));
    expect(bad).toEqual([]);
    const [outer, inner] = [await record.boundingBox(), await record.locator("table").boundingBox()];
    expect(inner!.width).toBeLessThanOrEqual(outer!.width + 0.5);
    for (const day of await days.all()) expect((await day.boundingBox())!.height).toBeLessThan(46); // سطرٌ واحد
    expect(await record.locator("table").evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/IBM[ _]Plex[ _]Sans[ _]Arabic/);
  });
}
