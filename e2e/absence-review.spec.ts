/** كشف «مراجعة الغياب» على ٣٦٠px: طلب الفتح، والتصحيح، والتأكيد. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const row = (studentId: string, name: string, extra = {}) => ({ studentId, name, status: "ABSENT_UNEXCUSED", state: "PENDING", recited: [], deducted: 10, returned: 0, ...extra });

async function open(page: Page, o: { canUnlock: boolean; locked: boolean }) {
  const sent: [string, Record<string, unknown>][] = [];
  const day = { date: "2026-11-10", locked: o.locked, requested: false, rows: [row("s1", "طالب تجريبي أول", { recited: ["tarseekh", "murajaah"] }), row("s2", "طالب تجريبي ثانٍ")] };
  await page.setViewportSize({ width: 360, height: 780 });
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", roles: [o.canUnlock ? "SUPER_ADMIN" : "TEACHER"], muddakirStaff: [] } }));
  await page.route("**/api/attendance/review", (r) => {
    if (r.request().method() === "POST") { sent.push(["confirm", r.request().postDataJSON()]); day.rows[1].state = "CONFIRMED"; return r.fulfill({ status: 201, json: { ok: true } }); }
    return r.fulfill({ json: { pending: day.rows.filter((x) => x.state === "PENDING").length, canUnlock: o.canUnlock, circles: [{ circleId: "c1", name: "حلقة تجريبية", teacherName: "معلّم تجريبي", days: [day] }] } });
  });
  await page.route("**/api/circles/c1/attendance/unlock**", (r) => {
    const request = r.request().url().endsWith("unlock-request");
    sent.push([request ? "request" : "unlock", r.request().postDataJSON()]);
    if (request) day.requested = true; else day.locked = false;
    return r.fulfill({ status: 201, json: {} });
  });
  await page.route("**/api/circles/c1/mark-attendance", (r) => {
    sent.push(["mark", r.request().postDataJSON()]);
    Object.assign(day.rows[0], { state: "CORRECTED", status: "PRESENT", deducted: 0, returned: 10 });
    return r.fulfill({ status: 201, json: { status: "PRESENT" } });
  });
  await page.goto("/admin/attendance/review");
  await expect(page.getByTestId("review-row")).toHaveCount(2, { timeout: 15_000 });
  return sent;
}

test("المعلّم في يومٍ مقفل: يطلب الفتح أو يؤكّد الغياب", async ({ page }) => {
  const sent = await open(page, { canUnlock: false, locked: true });
  const rows = page.getByTestId("review-row");
  await expect(rows.nth(0)).toContainText("سمّع ذلك اليوم: الترسيخ · المراجعة");
  await expect(rows.nth(0)).toContainText("النقاط المخصومة: ١٠");
  await expect(rows.nth(0).getByRole("button", { name: "كان حاضراً" })).toBeDisabled();
  await page.getByRole("button", { name: "اطلب فتح اليوم" }).click();
  await expect(page.getByTestId("review-day")).toContainText("ينتظر موافقة الإدارة");
  await rows.nth(1).getByRole("button", { name: "غائب فعلاً" }).click();
  await expect(rows.nth(1)).toContainText("تأكد غيابه");
  expect(sent.map((x) => x[0])).toEqual(["request", "confirm"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("الإدارة تفتح اليوم ثم تصحّح، والنقاط تعود", async ({ page }) => {
  const sent = await open(page, { canUnlock: true, locked: true });
  await page.getByRole("button", { name: "افتح اليوم للتصحيح" }).click();
  const first = page.getByTestId("review-row").first();
  await first.getByRole("button", { name: "كان حاضراً" }).click();
  await expect(first).toContainText("صُحّح إلى: حاضر");
  await expect(first).toContainText("أعيدت النقاط المخصومة: ١٠");
  expect(sent.map((x) => x[0])).toEqual(["unlock", "mark"]);
  expect(sent[1][1]).toEqual({ studentId: "s1", status: "PRESENT", date: "2026-11-10" });
});
