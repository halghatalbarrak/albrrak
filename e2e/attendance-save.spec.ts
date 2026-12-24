/** شاشة «الحضور»: ما يُحفظ هو ما يظهر. الحاضر يُرسَل حاضراً، ولا يُترك ليعدّه الخادم غائباً. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const row = (studentId: string, name: string, status: string) => ({ studentId, name, status, note: null, programKey: "MARAQI" });
const ROSTER = [row("s1", "طالب تجريبي أول", "ABSENT_UNEXCUSED"), row("s2", "طالب تجريبي ثانٍ", "PRESENT"), row("s3", "طالب تجريبي ثالث", "LATE")];
type Body = { date: string; exceptions: { studentId: string; status: string }[] };

async function open(page: Page): Promise<Body[]> {
  const sent: Body[] = [];
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "معلّم تجريبي", roles: ["TEACHER"], muddakirStaff: [] } }));
  await page.route("**/api/attendance/circles", (r) => r.fulfill({ json: { circles: [{ id: "c1", nameAr: "حلقة تجريبية" }] } }));
  await page.route("**/api/circles/c1/attendance**", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: { roster: ROSTER } });
    sent.push(r.request().postDataJSON() as Body);
    return r.fulfill({ status: 201, json: { total: 3, present: 2, absent: 1 } });
  });
  return sent;
}
const statuses = (b: Body) => Object.fromEntries(b.exceptions.map((m) => [m.studentId, m.status]));

test("الحفظ يرسل حالة كلّ طالب، والحاضر منهم", async ({ page }) => {
  const sent = await open(page);
  await page.goto("/admin/attendance");
  await page.getByRole("button", { name: "ارفع حضور الحلقة" }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(statuses(sent[0])).toEqual({ s1: "ABSENT_UNEXCUSED", s2: "PRESENT", s3: "LATE" });
});

test("رصدٌ محفوظٌ بلا اتّصالٍ من النسخة السابقة: من ليس فيه كان حاضراً", async ({ page }) => {
  const sent = await open(page);
  await page.addInitScript(() => localStorage.setItem("albrrak.attendance.queue", JSON.stringify([{ circleId: "c1", date: "2026-12-20", exceptions: [{ studentId: "s3", status: "ABSENT_UNEXCUSED" }] }])));
  await page.goto("/admin/attendance");
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].date).toBe("2026-12-20");
  expect(statuses(sent[0])).toEqual({ s1: "PRESENT", s2: "PRESENT", s3: "ABSENT_UNEXCUSED" });
});
