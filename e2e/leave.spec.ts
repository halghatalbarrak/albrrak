/** استئذان وليّ الأمر على الجوال: يومٌ، ومدّةٌ، ومتكرّر، وإلغاء ما بقي، وظهوره لمن يعتمده. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const LEAVE = { id: "l1", from: "2026-05-10", to: "2026-07-10", weekdays: [1, 3], cancelledFrom: null, reason: "علاج طبيعي", state: "APPROVED", note: null, days: 17, left: 15 };

async function base(page: Page, path: string, role: string, locale = "ar") {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.clock.setFixedTime(new Date("2026-05-13T08:00:00Z"));
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { userId: "u1", name: "مستخدم تجريبي", roles: [role], muddakirStaff: [] } }));
  await page.route(/\/api\/guardian\/children(\?.*)?$/, (r) => r.fulfill({ json: { pendingEventsCount: 0, pendingMarketCount: 0, children: [{ studentId: "s1", name: "ابن تجريبي", programName: "مراقي", attendance: { status: "PRE_EXCUSED" }, session: null, points: 0, nextStationLabel: null, todayPoints: 0, weekPoints: 0, khatmEstimate: null }] } }));
  let leaves: object[] = [LEAVE];
  await page.route("**/api/guardian/children/s1/leaves", (r) => r.fulfill({ json: { leaves } }));
  const sent: { url: string; body: unknown }[] = [];
  await page.route("**/api/attendance/excuse**", (r) => {
    sent.push({ url: new URL(r.request().url()).pathname, body: r.request().postDataJSON() });
    return r.fulfill({ status: 201, json: { approvalId: "new" } });
  });
  await page.route("**/api/attendance/excuse/l1/cancel", (r) => {
    sent.push({ url: "cancel", body: null });
    leaves = [{ ...LEAVE, state: "CANCELLED", cancelledFrom: "2026-05-13", left: 0 }];
    return r.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/approvals", (r) => r.fulfill({ json: { transitions: [], graduations: [], others: [{ approvalId: "l1", kind: "ABSENCE_EXCUSE", name: "طالب تجريبي", date: null, reason: "علاج طبيعي", leave: { ...LEAVE, days: 17 }, proposedAt: "2026-05-10T08:00:00Z" }] } }));
  await page.goto(path);
  return sent;
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("ثلاثة أنواع من الاستئذان تُرسَل كما اختارها الوليّ", async ({ page }) => {
  const sent = await base(page, "/guardian", "GUARDIAN");
  const box = page.getByTestId("leave");
  const form = page.getByTestId("leave-form");
  const send = async () => { await form.getByLabel("السبب").fill("سفر"); await form.getByRole("button", { name: "إرسال الطلب" }).click(); await expect(box.getByRole("status")).toContainText("ينتظر الاعتماد"); };

  await box.getByRole("button", { name: "طلب استئذان" }).click();
  await form.getByLabel("التاريخ").fill("2026-05-14");
  await send();
  await box.getByRole("button", { name: "طلب استئذان" }).click();
  await form.getByRole("button", { name: "من تاريخ إلى تاريخ" }).click();
  await form.getByLabel("من", { exact: true }).fill("2026-05-17");
  await form.getByLabel("إلى", { exact: true }).fill("2026-05-20");
  await send();
  await box.getByRole("button", { name: "طلب استئذان" }).click();
  await form.getByRole("button", { name: "كل أسبوع" }).click();
  await expect(form.getByRole("button", { name: "إرسال الطلب" })).toBeDisabled();
  await form.getByRole("button", { name: "الاثنين" }).click();
  await form.getByLabel("من", { exact: true }).fill("2026-05-17");
  await expect(form.getByLabel("إلى", { exact: true })).toHaveAttribute("max", "2026-09-17");
  await form.getByLabel("إلى", { exact: true }).fill("2026-06-17");
  expect(await fits(page)).toBeLessThanOrEqual(0);
  await send();

  const leave = { kind: "LEAVE", studentId: "s1", reason: "سفر" };
  expect(sent.map((x) => x.body)).toEqual([
    { ...leave, from: "2026-05-14", to: "2026-05-14", weekdays: null },
    { ...leave, from: "2026-05-17", to: "2026-05-20", weekdays: null },
    { ...leave, from: "2026-05-17", to: "2026-06-17", weekdays: [1] },
  ]);
});

test("إلغاء ما بقي يطلب تأكيداً ثمّ يظهر ملغى", async ({ page }) => {
  const sent = await base(page, "/guardian", "GUARDIAN");
  const row = page.getByTestId("leave-row");
  await expect(row).toContainText("كل الاثنين والأربعاء");
  await expect(row).toContainText("الباقي منها: ١٥");
  await row.getByRole("button", { name: "إلغاء ما بقي" }).click();
  expect(sent).toHaveLength(0);
  await row.getByRole("button", { name: "نعم، ألغِ ما بقي" }).click();
  await expect(row).toContainText("أُلغي ما بقي من الأربعاء");
  await expect(row.getByRole("button")).toHaveCount(0);
  expect(sent.map((x) => x.url)).toEqual(["cancel"]);
});

for (const [locale, add, every] of [["en", "Request leave", "Every Monday, Wednesday"], ["ru", "Отпроситься", "Каждую неделю"]] as const) {
  test(`بلغة ${locale}`, async ({ page }) => {
    await base(page, "/guardian", "GUARDIAN", locale);
    await expect(page.getByTestId("leave-row")).toContainText(every);
    await page.getByRole("button", { name: add }).click();
    await expect(page.getByTestId("leave-form")).toBeVisible();
    expect(await fits(page)).toBeLessThanOrEqual(0);
  });
}

test("من يعتمد يرى المدّة وعدد أيّام الحلقات", async ({ page }) => {
  await base(page, "/admin/approvals", "SUPER_ADMIN");
  await expect(page.getByTestId("leave-span").first()).toContainText("أيام الحلقات: ١٧");
});
