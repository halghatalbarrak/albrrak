/** تغيير المسار في مُدَّكِر: قرار المدير، ورأي المشرف، والإشعار بالنتيجة. بيانات وهميّة. */
import { test, expect, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const H = "حافظ تجريبي", SUP = "مشرف تجريبي";
const ROW = { studentId: "h1", name: H, track: 1, requested: 2, day: "2027-01-02", opinion: "محفوظه متين", opinionBy: SUP };

async function open(page: Page, url: string, me: object, locale = "ar") {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مستخدم تجريبي", userId: "user-1", roles: [], muddakirStaff: [], ...me } }));
  await page.goto(url);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }) : null);

for (const locale of ["ar", "en", "ru"]) {
  test(`المدير (${locale}): إشعارٌ بالطلب، ثمّ يقبل ويرفض بسبب`, async ({ page }) => {
    const sent: unknown[] = [], seen: unknown[] = [];
    let rows = [ROW, { ...ROW, studentId: "h2", name: `${H} 2`, opinion: null, opinionBy: null }];
    await page.route("**/api/muddakir/notices", (r) => {
      if (r.request().method() === "PATCH") { seen.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true } }); }
      return r.fulfill({ json: { notices: [{ id: "n1", kind: "TRACK_REQUESTED", name: H, track: 2, at: "2027-01-02T10:00:00.000Z" }] } });
    });
    await page.route("**/api/muddakir/requests**", (r) => r.fulfill({ json: { canManage: true, canDecide: true, mine: [], pending: [{ id: "r1", type: "SET_STAFF", payload: {}, studentId: null, about: "شخص تجريبي", requestedBy: "a", requestedByName: "إداري تجريبي", requestedAt: "2027-01-01T10:00:00Z", status: "PENDING", decisionReason: null }] } }));
    await page.route("**/api/muddakir/track", (r) => {
      if (r.request().method() === "POST") { const b = r.request().postDataJSON() as { studentId: string }; sent.push(b); rows = rows.filter((x) => x.studentId !== b.studentId); return r.fulfill({ json: { ok: true } }); }
      return r.fulfill({ json: { requests: rows } });
    });
    await open(page, "/admin/muddakir/requests", { muddakirStaff: ["MANAGER"] }, locale);
    const cards = page.getByTestId("track-request"), notice = page.getByTestId("muddakir-notice");
    await expect(cards).toHaveCount(2, { timeout: 15_000 });
    await expect(notice).toHaveCount(1);
    await expect(cards.first()).toContainText("محفوظه متين");
    expect(await overflow(page)).toBe(0);
    await shot(page, `track-${locale}`);
    await notice.getByRole("button").click();
    await expect(notice).toHaveCount(0);
    expect(seen).toEqual([{ id: "n1" }]);
    await cards.first().getByRole("button").first().click();
    await expect(cards).toHaveCount(1);
    await cards.getByRole("textbox").fill("بعد شهر");
    await cards.getByRole("button").last().click();
    await expect(cards).toHaveCount(0);
    expect(sent).toEqual([{ action: "approve", studentId: "h1", track: 2 }, { action: "reject", studentId: "h2", track: 2, reason: "بعد شهر" }]);
  });
}

test("المدير: يغيّر مسار الحافظ من بطاقته بلا طلب", async ({ page }) => {
  let sent: unknown;
  const h = { studentId: "h1", name: H, stage: 1, supervisorId: "s", supervisorName: SUP, deliveryMode: "IN_PERSON", track: 1, pendingTrack: null as number | null, mode: "ACTIVE", tilawaEnabled: false, memorized: 20, paused: null };
  await page.route("**/api/muddakir", (r) => r.fulfill({ json: { canManage: true, hafiz: [h], supervisors: [], tracks: [1, 2, 3] } }));
  await page.route("**/api/muddakir/track", (r) => { sent = r.request().postDataJSON(); h.pendingTrack = 2; return r.fulfill({ json: { from: "2027-01-03" } }); });
  await open(page, "/admin/muddakir", { muddakirStaff: ["MANAGER"] });
  const card = page.getByTestId("hafiz-card");
  await card.getByRole("button").first().click({ timeout: 15_000 });
  await card.getByRole("button", { name: "تغيير المسار" }).click();
  await shot(page, "track-change");
  await page.getByRole("button", { name: "وجهان/يوم" }).click();
  await expect(card).toContainText("من الغد: وجهان/يوم");
  expect(sent).toEqual({ action: "set", studentId: "h1", track: 2 });
});

test("إدارة المنصّة ترى طلبات الإداري ولا تبتّ", async ({ page }) => {
  await page.route("**/api/muddakir/track", (r) => r.fulfill({ json: { requests: [] } }));
  await page.route("**/api/muddakir/requests**", (r) => r.fulfill({ json: { canManage: true, canDecide: false, mine: [], pending: [{ id: "r1", type: "SET_MODE", payload: {}, studentId: "h1", about: H, requestedBy: "a", requestedByName: "إداري تجريبي", requestedAt: "2027-01-01T10:00:00Z", status: "PENDING", decisionReason: null }] } }));
  await open(page, "/admin/muddakir/requests", { roles: ["SUPER_ADMIN"] });
  await expect(page.getByText("يعتمدها مدير مُدَّكِر وحده.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(`تغيير الوضع · ${H}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "موافقة", exact: true })).toHaveCount(0);
});

test("المشرف: يكتب رأيه، ولا زرّ اعتماد عنده", async ({ page }) => {
  let sent: unknown;
  const ind = { stage: 1, track: 1, shortfallDays: 0, makeupPending: 0, excusesThisMonth: 0, excuseLimit: null, excuseLimitExceeded: false, repErrors: 0, weakFaces: 0, openTreatments: 0, trackRequestPending: true };
  await page.route("**/api/muddakir/track", (r) => { sent = r.request().postDataJSON(); return r.fulfill({ json: { ok: true } }); });
  await page.route("**/api/muddakir/supervisor**", (r) => r.fulfill({ json: r.request().url().includes("studentId") ? {
    studentId: "h1", name: H, track: 1, pendingTrack: null, effectiveFrom: null, reviewCycleDays: 7, tracks: [1, 2, 3],
    week: { weekStart: "2026-12-24", weekEnd: "2026-12-30", meetingDay: "WEDNESDAY", confirmed: true, heardCount: 1 },
    facesToHear: [], heardThisWeek: [], openTreatments: [], trackRequest: { track: 2, opinion: null }, decidesTrack: false,
    stageProgress: null, tathbit: null, indicators: ind, attendance: "NONE", deputy: null, log: [],
  } : { canManageAll: false, meetingOn: "2026-12-30", hafiz: [{ ...ind, studentId: "h1", name: H, attendance: "NONE", deputy: null }] } }));
  await open(page, "/muddakir/supervisor", { muddakirStaff: ["SUPERVISOR"] });
  await page.getByRole("button", { name: "فتح", exact: true }).first().click({ timeout: 15_000 });
  const box = page.getByTestId("track-opinion");
  await expect(box).toContainText("طلب الحافظ المسار: وجهان/يوم");
  await expect(box.getByRole("button")).toHaveCount(1);
  await box.getByRole("textbox").fill("يستطيع");
  await shot(page, "track-opinion");
  await box.getByRole("button", { name: "حفظ الرأي" }).click();
  await expect(box).toContainText("حُفظ رأيك.");
  expect(sent).toEqual({ action: "opinion", studentId: "h1", text: "يستطيع" });
});

test("الحافظ: تصله النتيجة", async ({ page }) => {
  await page.route("**/api/muddakir/notices", (r) => r.fulfill({ json: { notices: [{ id: "n1", kind: "TRACK_REJECTED", name: null, track: 3, reason: "بعد شهر", at: "2027-01-02T10:00:00.000Z" }] } }));
  await page.route("**/api/muddakir/today**", (r) => r.fulfill({ status: 403, json: { key: "hafizSuspended" } }));
  await open(page, "/muddakir", { roles: ["STUDENT"], isMuddakirHafiz: true });
  await expect(page.getByTestId("muddakir-notice")).toContainText("لم يُقبل طلبك تغيير المسار إلى: 3 أوجه/يوم.", { timeout: 15_000 });
  await expect(page.getByTestId("muddakir-notice")).toContainText("السبب: بعد شهر");
});
