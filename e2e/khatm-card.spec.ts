/** بطاقة الختمة أعلى شاشات كلّ دور، وفي صفوف القوائم، بعرض الجوال وبثلاث لغات. بيانات وهميّة. */
import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block", viewport: { width: 360, height: 780 } });
const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const AHEAD = { kind: "DATE", date: day(900), previousDate: day(990), remainingUnits: 300, holidaysThrough: null, donePct: 45 };
const BEHIND = { ...AHEAD, date: day(1000), previousDate: day(940), donePct: 20 };
const NONE = { kind: "NO_PROGRESS", donePct: 12 };
const CARDS: Record<string, object> = { me: AHEAD, s1: AHEAD, s2: BEHIND, s3: NONE };

async function open(page: Page, url: string, roles: string[], locale = "ar", more: Record<string, unknown> = {}) {
  const asked: string[] = [];
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { userId: "user-1", name: "مستخدم تجريبي", roles, muddakirStaff: more.staff ?? [], student: roles.includes("STUDENT") ? { id: "s1", state: "IN_MARAQI" } : null } }));
  await page.route("**/api/khatm?*", (r) => {
    const ids = new URL(r.request().url()).searchParams.get("ids")!;
    asked.push(ids);
    return r.fulfill({ json: Object.fromEntries(ids.split(",").map((id) => [id, CARDS[id]])) });
  });
  for (const [path, json] of Object.entries(more)) if (path.startsWith("**")) await page.route(path, (r) => r.fulfill({ json: json as object }));
  await page.goto(url);
  return asked;
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test("الطالب: التاريخ بالتقويمين، والباقي، والتحسّن بالأخضر، والمنجز", async ({ page }) => {
  await open(page, "/me", ["STUDENT"]);
  const card = page.getByTestId("khatm-card");
  await expect(card.getByTestId("khatm-date")).toContainText("هـ", { timeout: 10_000 });
  await expect(card.getByTestId("khatm-date")).toContainText(/\d م|\dم/);
  await expect(card.getByTestId("khatm-left")).toHaveText(/^بقي سنتان و/);
  await expect(card.getByTestId("khatm-trend")).toHaveText(/↑ تحسن: سيختم قبل الموعد بـ3 أشهر/);
  await expect(card.getByTestId("khatm-done")).toHaveText("المنجز 45%");
  await fits(page);
});

for (const [locale, left, trend] of [["en", /2 years.* left/, /↑ Improving: will finish 3 months earlier/], ["ru", /Осталось: 2 года/, /↑ Улучшение: завершит раньше на 3 месяца/]] as const) {
  test(`البطاقة بلغة ${locale} بلا حرفٍ عربيّ`, async ({ page }) => {
    await open(page, "/me", ["STUDENT"], locale);
    const card = page.getByTestId("khatm-card");
    await expect(card.getByTestId("khatm-left")).toHaveText(left, { timeout: 10_000 });
    await expect(card.getByTestId("khatm-trend")).toHaveText(trend);
    expect(await card.innerText()).not.toMatch(/[\u0600-\u06FF]/);
  });
}

test("وليّ الأمر: بطاقةٌ لكلّ ابن، ومن تأخّر بالأحمر", async ({ page }) => {
  const child = { studentId: "s2", name: "ابن تجريبي", programName: null, attendance: { status: null, noClass: false }, session: null, points: 0, nextStationLabel: null, todayPoints: 0, weekPoints: 0, khatmEstimate: BEHIND };
  await open(page, "/guardian", ["GUARDIAN"], "ar", { "**/api/guardian/children": { pendingEventsCount: 0, pendingMarketCount: 0, children: [child] } });
  await expect(page.getByTestId("khatm-trend")).toHaveText("↓ تأخر: تأخر موعده شهرين", { timeout: 10_000 });
  await fits(page);
});

test("المعلّم: سطرٌ لكلّ طالبٍ بنداءٍ واحد، والبطاقة أعلى لوحته", async ({ page }) => {
  const student = (n: number) => ({ studentId: `s${n}`, name: `طالب تجريبي ${n}`, program: "MARAQI", attendanceStatus: "PRESENT", weeklyPercent: null });
  const asked = await open(page, "/admin/unified", ["TEACHER"], "ar", {
    "**/api/attendance/circles": { circles: [{ id: "c1", nameAr: "حلقة تجريبية" }] }, "**/api/economy/grant": { items: [] },
    "**/api/circles/c1/unified?*": { students: [1, 2, 3].map(student) }, "**/api/students/*/unified-panel?*": { today: { newHifz: { kind: "NO_TRACK" }, tarseekh: null, murajaah: null } },
  });
  const rows = page.getByTestId("khatm-line");
  await expect(rows).toHaveCount(3, { timeout: 10_000 });
  await expect(rows.nth(0)).toContainText("سيختم قبل الموعد");
  await expect(rows.nth(1)).toContainText("تأخر موعده شهرين");
  await expect(rows.nth(2)).toContainText("لم يُحدَّد بعد: حفظه الجديد في آخر 30 يوماً لا يكفي للتقدير");
  expect(asked).toEqual(["s1,s2,s3"]);
  await fits(page);
  await page.getByTestId("student-row").nth(1).getByRole("button").click();
  await expect(page.getByTestId("khatm-card").getByTestId("khatm-trend")).toContainText("تأخر موعده شهرين");
  await fits(page);
});

test("مشرف المُدَّكِر: سطرٌ لكلّ حافظ", async ({ page }) => {
  const h = { studentId: "s1", name: "حافظ تجريبي", stage: 1, track: 1, shortfallDays: 0, makeupPending: 0, excusesThisMonth: 0, excuseLimit: null, excuseLimitExceeded: false, repErrors: 0, weakFaces: 0, openTreatments: 0, trackRequestPending: false };
  await open(page, "/muddakir/supervisor", ["ARIF"], "ar", { "**/api/muddakir/supervisor": { hafiz: [h] } });
  await expect(page.getByTestId("khatm-line")).toContainText("المنجز 45%", { timeout: 10_000 });
  await fits(page);
});

test("المانح: من يكفلهم بلا أسماء، والمدّة تقريبيّة بلا تاريخ", async ({ page }) => {
  const students = [
    { kind: "ABOUT", donePct: 45, left: { years: 2, months: 5, days: 0 }, trend: { kind: "AHEAD", span: { years: 0, months: 3, days: 0 } } }, { kind: "NO_TRACK", donePct: 0 },
  ];
  await open(page, "/admin/donor", ["DONOR"], "ar", { "**/api/donor/khatm": { circles: [{ circleName: "حلقة تجريبية", students }] } });
  const rows = page.getByTestId("sponsored-student");
  await expect(rows.first()).toContainText("بقي نحو سنتين و5 أشهر", { timeout: 10_000 });
  await expect(rows.first()).toContainText("طالب 1");
  await expect(rows.first()).not.toContainText("هـ");
  await expect(rows.nth(1)).toContainText("لم يُحدَّد بعد: لم يبدأ مسار الحفظ");
  await fits(page);
});

test("الإدارة: قائمة من تأخّر موعده أكثر من شهرٍ في المتابعة", async ({ page }) => {
  const row = (studentId: string, name: string, reasons: string[]) => ({ studentId, userId: studentId, name, reasons, absentDays: 0, daysWithoutHifz: 0, startedOn: {}, circleId: "c1", circleName: "حلقة تجريبية", teacherName: "معلّم تجريبي", followed: null, khatm: CARDS[studentId] });
  await open(page, "/admin/analytics", ["CIRCLE_MANAGER"], "ar", { "**/api/admin/dashboard*": { donorMode: false, todayIso: day(0), circleComparison: [], followUp: [row("s2", "طالب تجريبي 2", ["NO_GUARDIAN", "KHATM_DELAYED"]), row("s1", "طالب تجريبي 1", ["NO_GUARDIAN"])], todayCircles: [], students: [], charts: [] } });
  const head = page.getByTestId("group-header-KHATM_DELAYED");
  await expect(head).toContainText("تأخر موعد ختمته أكثر من شهر", { timeout: 10_000 });
  await expect(head).toContainText("1");
});
