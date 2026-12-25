/** الحضور في الشاشة الموحّدة: يُرسَل من أُشِّر وحده، ويُصحَّح يومٌ مضى، وما انقطعت شبكته يبقى في الجهاز ثمّ يُرسَل. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
type Sent = { url: string; body: Record<string, unknown> };
interface Server { sent: Sent[]; days: string[]; mode: "ok" | "offline" | "locked" }

const student = (studentId: string, name: string, attendanceStatus: string | null) => ({
  studentId, name, program: "MARAQI", attendanceStatus, todayHifzDone: false, tarseekhDone: null, stageLabel: null, hizb: null, weeklyPercent: null,
  weeklyComplete: false, deferredToday: false, mustRepeat: false, started: true, yesterday: null, required: null, points: 0, todayPoints: 0,
});

async function open(page: Page, o: { mode?: Server["mode"]; queue?: [string, unknown]; path?: string } = {}): Promise<Server> {
  const server: Server = { sent: [], days: [], mode: o.mode ?? "ok" };
  const saved: Record<string, string> = {};
  await page.setViewportSize({ width: 360, height: 800 });
  await page.clock.setFixedTime(new Date("2026-12-22T14:00:00Z")); // ثلاثاء
  await page.addInitScript(([s, q]) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? (s as string) : orig.call(this, key); };
    if (q && !orig.call(sessionStorage, "seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem((q as [string, unknown])[0], JSON.stringify((q as [string, unknown])[1])); }
  }, [SESSION, o.queue ?? null] as const);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { userId: "u1", name: "معلّم تجريبي", roles: ["TEACHER"], muddakirStaff: [] } }));
  await page.route("**/api/attendance/review", (r) => r.fulfill({ json: { pending: 0, canUnlock: false, circles: [] } }));
  await page.route("**/api/attendance/circles", (r) => r.fulfill({ json: { circles: [{ id: "c1", nameAr: "حلقة تجريبية" }, { id: "c2", nameAr: "حلقة ثانية" }] } }));
  await page.route("**/api/economy/grant", (r) => r.fulfill({ json: { items: [] } }));
  await page.route("**/api/students/**/unified-panel**", (r) => r.fulfill({ json: { today: { status: "ACTIVE", newHifz: null, tarseekh: [], murajaah: null, hasTarsikh: false, hasMuraja: false }, qaidah: null, manualGranted: [] } }));
  await page.route("**/api/circles/*/unified**", (r) => {
    const url = new URL(r.request().url());
    const date = url.searchParams.get("date")!;
    server.days.push(date);
    const first = url.pathname.includes("/c1/");
    return r.fulfill({ json: { students: first
      ? [student("s1", "طالب تجريبي أول", saved[`s1|${date}`] ?? null), student("s2", "طالب تجريبي ثانٍ", saved[`s2|${date}`] ?? null)]
      : [student("s9", "طالب الحلقة الثانية", null)] } });
  });
  const post = (kind: "mark-attendance" | "attendance") => page.route(`**/api/circles/c1/${kind}*`, (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: { roster: [{ studentId: "s1" }, { studentId: "s2" }] } });
    if (server.mode === "offline") return r.abort("internetdisconnected");
    const body = r.request().postDataJSON() as Record<string, unknown>;
    server.sent.push({ url: kind, body });
    if (server.mode === "locked") return r.fulfill({ status: 400, json: { error: "اليوم مقفل", key: "attendanceDayLocked" } });
    if (kind === "mark-attendance") saved[`${String(body.studentId)}|${String(body.date)}`] = String(body.status);
    return r.fulfill({ status: 201, json: { status: body.status } });
  });
  await post("mark-attendance");
  await post("attendance");
  await page.goto(o.path ?? "/admin/unified");
  return server;
}
const row = (page: Page, id: string) => page.locator(`[data-student-id="${id}"] button`);

test("رابط «الحضور» القديم يفتح الشاشة الموحّدة، ولا يُرسَل إلّا من أُشِّر", async ({ page }) => {
  const server = await open(page, { path: "/admin/attendance" });
  await expect(page).toHaveURL(/\/admin\/unified/);
  await row(page, "s1").click();
  await page.getByTestId("att-btn-PRESENT").click();
  await expect.poll(() => server.sent.length).toBe(1);
  expect(server.sent[0]).toEqual({ url: "mark-attendance", body: { studentId: "s1", status: "PRESENT", date: "2026-12-22" } });
});

test("يومٌ مضى: يُعدَّل حضوره وحده، والعودة إلى اليوم بضغطة", async ({ page }) => {
  const server = await open(page);
  await expect(row(page, "s1")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("day-pick").fill("2026-12-21");
  await expect(page.getByTestId("past-day")).toBeVisible();
  await expect.poll(() => server.days.at(-1)).toBe("2026-12-21");
  await row(page, "s1").click();
  await expect(page.getByTestId("student-inline-card").locator("section")).toHaveCount(1);
  await page.getByTestId("att-btn-LATE").click();
  await expect.poll(() => server.sent[0]?.body).toEqual({ studentId: "s1", status: "LATE", date: "2026-12-21" });
  await page.getByTestId("panel-back").click();
  await page.getByTestId("day-today").click();
  await expect(page.getByTestId("past-day")).toHaveCount(0);
  await expect.poll(() => server.days.at(-1)).toBe("2026-12-22");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("بلا اتّصال: يبقى في الجهاز، ثمّ يُرسَل ويختفي التنبيه", async ({ page }) => {
  const server = await open(page, { mode: "offline" });
  await row(page, "s1").click();
  await page.getByTestId("att-btn-PRESENT").click();
  await expect(page.getByTestId("att-btn-PRESENT")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("panel-back").click();
  await expect(page.getByTestId("attendance-pending")).toContainText("(1)");
  expect(server.sent).toHaveLength(0);
  server.mode = "ok";
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => server.sent.map((x) => x.body)).toEqual([{ studentId: "s1", status: "PRESENT", date: "2026-12-22" }]);
  await expect(page.getByTestId("attendance-pending")).toHaveCount(0);
});

test("رصدٌ محفوظٌ ليومٍ مقفل: لا يُفقد، ومعه «طلب فتح»", async ({ page }) => {
  await open(page, { mode: "locked", queue: ["albrrak.attendance.marks", [{ circleId: "c1", studentId: "s1", date: "2026-12-20", status: "PRESENT" }]] });
  const box = page.getByTestId("attendance-pending");
  await expect(box).toContainText("اليوم مقفل", { timeout: 15_000 });
  await expect(box.getByRole("button", { name: "طلب فتح" })).toBeVisible();
  await expect(box).toContainText("(1)");
});

test("رصدٌ محفوظٌ من الشاشة السابقة: من ليس فيه كان حاضراً", async ({ page }) => {
  const server = await open(page, { queue: ["albrrak.attendance.queue", [{ circleId: "c1", date: "2026-12-20", exceptions: [{ studentId: "s2", status: "ABSENT_UNEXCUSED" }] }]] });
  await expect.poll(() => server.sent.length).toBe(1);
  expect(server.sent[0]).toEqual({ url: "attendance", body: { date: "2026-12-20", exceptions: [{ studentId: "s1", status: "PRESENT" }, { studentId: "s2", status: "ABSENT_UNEXCUSED" }] } });
  await expect(page.getByTestId("attendance-pending")).toHaveCount(0);
});

test("رابط طالبٍ في حلقةٍ أخرى يفتح حلقته ولوحته", async ({ page }) => {
  await open(page, { path: "/admin/unified?circle=c2&student=s9" });
  await expect(page.getByTestId("student-inline-card")).toContainText("طالب الحلقة الثانية", { timeout: 15_000 });
});
