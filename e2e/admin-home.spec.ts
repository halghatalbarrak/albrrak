/**
 * §٢ — رئيسيّة الإدارة: الترتيب، وجدول رفع المعلّمين، وزرّ «الرئيسية». بيانات وهميّة.
 */
import { test, expect, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});

const TODAY = "2026-12-23";
const cell = (date: string, status: string, uploadedAt: string | null = null) => ({ date, status, uploadedAt });
const HOME = {
  today: TODAY, now: `${TODAY}T14:45:00.000Z`,
  monthDays: ["2026-12-20", "2026-12-21", "2026-12-22", TODAY, "2026-12-24", "2026-12-25"],
  deadline: { delayMinutes: 60, slotEnds: { ASR: "17:30", MAGHRIB: "19:30", ISHA: "21:30" }, circleEnds: {} },
  uploads: [{
    circleId: "c1", circleName: "حلقة تجريبية", teacherName: "معلّم تجريبي", timeSlot: "ASR", todayDeadline: `${TODAY}T15:30:00.000Z`,
    uploaded: 2, due: 3, late: 1, missed: 1, pct: 67,
    cells: [cell("2026-12-20", "ok", "2026-12-20T14:12:00.000Z"), cell("2026-12-21", "late", "2026-12-21T18:40:00.000Z"), cell("2026-12-22", "miss"), cell(TODAY, "today"), cell("2026-12-24", "none"), cell("2026-12-25", "none")],
  }],
  circles: [], attendance14: [], followUp: [], followUpTotal: 0,
  kpis: {
    students: 28, newThisMonth: 2, circles: 1, present: 24, recorded: 28, attendancePct: 86, avgAttendancePct: 82, mastered: 19, hifzFaces: 46, reviewFaces: 112,
    notUploaded: [], muddakir: { done: 0, total: 0, shortfall: 0, excused: 0 }, requests: { applications: 0, deliveries: 0, gifts: 0, approvals: 0, muddakir: 0 }, points: 0, pointsSpent: 0,
  },
  muddakir: { done: 0, madeUp: 0, shortfall: 0, excused: 0, open: 0, behind: [] }, khatmah: [],
  programs: { maraqi: 0, qaidah: 0, awaitingTest: 0, completed: 0, avgAge: null, withGuardian: 0, juz: 0 },
  stars: [], event: null, requests: [], notes: [], week: [], market: { toDeliver: 0, awaitingGuardian: 0, spentThisWeek: 0, soldOut: 0 },
};

async function open(page: Page, url: string, roles: string[], locale = "ar", home: object = HOME) {
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key);
    };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مدير تجريبي", roles, muddakirStaff: [] } }));
  await page.route("**/api/admin/home", (r) => r.fulfill({ json: home }));
  await page.goto(url);
}

for (const role of ["SUPER_ADMIN", "TECH_ADMIN", "CIRCLE_MANAGER"]) {
  test(`${role}: «/» يفتح رئيسيّة الإدارة، وزرّ «الرئيسية» إليها`, async ({ page }) => {
    await open(page, "/", [role]);
    await expect(page).toHaveURL(/\/admin$/, { timeout: 10_000 });
    await expect(page.getByRole("link", { name: "الرئيسية", exact: true }).first()).toHaveAttribute("href", "/admin");
  });
}

test("ثمانية مؤشّرات، ثمّ جدول الرفع مباشرةً", async ({ page }) => {
  await open(page, "/admin", ["SUPER_ADMIN"]);
  const kpis = page.getByTestId("home-kpis");
  await expect(kpis.getByRole("link")).toHaveCount(8, { timeout: 10_000 });
  expect(await kpis.evaluate((el) => (el.nextElementSibling as HTMLElement).dataset.testid)).toBe("upload-table");
});

test("خانة الرفع تبيّن تاريخها وحالتها ووقتها، والالتزام دون ٨٥٪ أحمر", async ({ page }) => {
  await open(page, "/admin", ["SUPER_ADMIN"]);
  const table = page.getByTestId("upload-table");
  const late = table.getByRole("button", { name: /رفع متأخراً.*وقت الرفع/ });
  await expect(late).toHaveText("م", { timeout: 10_000 });
  await late.hover();
  await expect(page.getByRole("tooltip")).toContainText("٩:٤٠");
  const [rate, danger] = await Promise.all([
    table.getByText("٦٧٪").evaluate((el) => getComputedStyle(el).color),
    page.evaluate(() => { const i = document.createElement("i"); i.style.color = "var(--color-danger)"; document.body.append(i); return getComputedStyle(i).color; }),
  ]);
  expect(rate).toBe(danger);
});

test("تعديل موعد الرفع يُرسل القيم الجديدة", async ({ page }) => {
  let body: unknown;
  await page.route("**/api/admin/upload-deadline", (r) => { body = r.request().postDataJSON(); return r.fulfill({ json: { deadline: HOME.deadline } }); });
  await open(page, "/admin", ["SUPER_ADMIN"]);
  await page.getByRole("button", { name: /موعد الرفع/ }).click();
  await page.getByLabel("المهلة بالدقائق").fill("45");
  await page.getByRole("button", { name: "احفظ" }).click();
  await expect.poll(() => body).toMatchObject({ delayMinutes: 45, slotEnds: { ASR: "17:30" } });
});

for (const locale of ["ar", "en", "ru"]) {
  test(`٣٩٠px بلغة ${locale}: الصفحة لا تتمرّر أفقيّاً`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "/admin", ["SUPER_ADMIN"], locale);
    await expect(page.getByTestId("upload-table")).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  });
}

// ── «طلبات تنتظرك» ──
const waiting = (requests: Partial<typeof HOME.kpis.requests>, rows: object[] = []) =>
  ({ ...HOME, kpis: { ...HOME.kpis, requests: { ...HOME.kpis.requests, ...requests } }, requests: rows });
const card = (page: Page) => page.getByTestId("home-kpis").getByRole("link", { name: /طلبات تنتظرك/ });

test("نوعٌ واحدٌ ينتظر: البطاقة تفتح صفحته، والصفحة تعرض العدد نفسه", async ({ page }) => {
  const others = [
    { approvalId: "a1", kind: "ABSENCE_EXCUSE", name: "طالب تجريبي", date: "2026-12-20", reason: "سفر" },
    { approvalId: "a2", kind: "ATTENDANCE_UNLOCK", name: "حلقة تجريبية", date: "2026-12-21", reason: "نسيان" },
  ];
  await page.route("**/api/approvals", (r) => r.fulfill({ json: { transitions: [], graduations: [], others } }));
  await open(page, "/admin", ["SUPER_ADMIN"], "ar", waiting({ approvals: others.length }));
  await expect(card(page)).toContainText("٢", { timeout: 10_000 });
  await card(page).click();
  await expect(page).toHaveURL(/\/admin\/approvals$/);
  await expect(page.getByTestId("approvals-other").getByRole("button", { name: "اعتماد" })).toHaveCount(others.length);
  await expect(page.getByText("لا اعتمادات معلّقة")).toHaveCount(0);

  const sent: string[] = [];
  await page.route("**/api/attendance/excuse/a1/decision", (r) => { sent.push(r.request().postData() ?? ""); return r.fulfill({ json: { status: "APPROVED" } }); });
  await page.getByTestId("approvals-other").getByRole("button", { name: "اعتماد" }).first().click();
  await expect.poll(() => sent.length).toBe(1);
  expect(JSON.parse(sent[0])).toMatchObject({ decision: "APPROVED" });
});

test("أنواعٌ متعدّدة: البطاقة تنزل إلى قائمتها، ولكلّ نوعٍ عدده ورابطه", async ({ page }) => {
  await open(page, "/admin", ["SUPER_ADMIN"], "ar", waiting({ applications: 2, deliveries: 1, gifts: 1, muddakir: 3 }));
  await expect(card(page)).toContainText("٧", { timeout: 10_000 });
  await card(page).click();
  const box = page.locator("#requests");
  await expect(box).toBeInViewport();
  for (const [name, href] of [["قيد ٢", "/admin/applications"], ["للتسليم ١", "/admin/market/orders"], ["ثمرات للاعتماد ١", "/admin/market"], ["مُدَّكِر ٣", "/admin/muddakir/requests"]])
    await expect(box.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
});
