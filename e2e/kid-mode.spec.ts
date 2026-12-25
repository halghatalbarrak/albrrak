/** وضع الطالب وربط جهازه: الشاشة والمنع والخروج. البيانات وهميّة، والمنع من الخادم حقيقيّ (middleware). */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const KID = { name: "albrrak.kid", value: "t", domain: "localhost", path: "/", httpOnly: true };
const WARDS = [
  { kind: "NEW", ranges: [{ fromSurah: 78, fromAyah: 1, toSurah: 78, toAyah: 16 }] },
  { kind: "REVIEW", ranges: [{ fromSurah: 112, fromAyah: 1, toSurah: 114, toAyah: 6 }] },
];
const screen = (more: object = {}) => ({ mode: "MODE", child: { studentId: "s1", name: "طالب تجريبي" }, children: [], wards: WARDS, qaidah: false, ...more });

async function setup(page: Page, kid: () => object | null, locale = "ar") {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/mushaf/marks**", (r) => r.fulfill({ json: { spots: [{ surah: 112, ayah: 2, word: 1, page: 604, kind: "ERROR", times: 1, last: "2026-01-19", reviewed: null }], today: [] } }));
  const sent: Record<string, unknown>[] = [];
  await page.route("**/api/kid", (r) => {
    if (r.request().method() === "GET") { const d = kid(); return d ? r.fulfill({ json: d }) : r.fulfill({ status: 401, json: { key: "kidDeviceEnded" } }); }
    sent.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill({ json: { ok: true } });
  });
  return sent;
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= 360);

test("لا يصل الطالب إلى أيّ صفحةٍ أو واجهةٍ أخرى: الخادم يعيده", async ({ page }) => {
  await setup(page, () => screen());
  await page.context().addCookies([KID]);
  for (const path of ["/guardian", "/", "/login", "/me", "/admin/users"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/kid$/);
  }
  for (const path of ["/api/guardian/children", "/api/me", "/api/guardian/kid"]) expect((await page.request.get(path)).status()).toBe(403);
  await expect(page.getByTestId("kid-screen")).toBeVisible();
  await expect(page.getByTestId("kid-ward-NEW")).toContainText("النبأ 1 — 16");
  await expect(page.getByTestId("kid-ward-REVIEW").getByRole("button", { name: "استمع" })).toBeVisible();
  await expect(page.getByTestId("mistake-spot")).toHaveCount(1);
  await expect(page.locator("a")).toHaveCount(0); // لا رابط يخرج به
  expect(await fits(page)).toBe(true);
});

test("وليّ الأمر يبدأ الوضع: تُرفع جلسته من المتصفّح، والخروج برمزه يعيدها", async ({ page }) => {
  await setup(page, () => screen());
  await page.addInitScript((s) => { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("sb-placeholder-auth-token", s); } }, SESSION);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return this === localStorage && /^sb-.*-auth-token$/.test(key) ? (Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k)) ? s : null) : orig.call(this, key); };
  }, SESSION);
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "وليّ أمر تجريبي", roles: ["GUARDIAN"], muddakirStaff: [] } }));
  await page.route("**/api/guardian/children", (r) => r.fulfill({ json: { pendingEventsCount: 0, pendingMarketCount: 0, children: [{ studentId: "s1", name: "طالب تجريبي", programName: null, attendance: { status: null, noClass: false }, session: null, points: 0, nextStationLabel: null, todayPoints: 0, weekPoints: 0, khatmEstimate: null }] } }));
  let body: Record<string, unknown> = {};
  await page.route("**/api/guardian/kid", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: { hasCode: false, children: [{ studentId: "s1", hasCode: false, reviews: [{ surah: 112, ayah: 2, word: 1, on: "2026-01-20" }] }], devices: [{ id: "d1", kind: "LINKED", label: "iPad", since: "2026-01-19T10:00:00Z", lastUsedAt: "2026-01-20T10:00:00Z", children: [{ studentId: "s1", name: "طالب تجريبي", lastUsedAt: "2026-01-20T10:00:00Z" }] }] } });
    body = r.request().postDataJSON() as Record<string, unknown>;
    return r.fulfill({ json: { ok: true, url: "http://localhost/kid#abc", qr: "data:image/gif;base64,R0lGODlhAQABAAAAACw=", expiresAt: "2026-01-20T10:15:00Z" } });
  });
  await page.goto("/guardian");
  await page.getByTestId("kid-devices").locator("summary").click();
  await expect(page.getByTestId("kid-device")).toContainText("iPad");
  await expect(page.getByTestId("kid-devices")).toContainText("الإخلاص");
  await page.getByRole("button", { name: "افصل الجهاز" }).click();
  await page.getByRole("button", { name: "افصل؟" }).click();
  await expect.poll(() => body).toEqual({ action: "end", deviceId: "d1" });

  await page.getByTestId("kid-link").click();
  await page.getByLabel(/رمز طالب تجريبي/).fill("١١١١");
  await page.getByRole("button", { name: "أظهر الرمز" }).click();
  await expect(page.getByRole("dialog").getByRole("img")).toBeVisible();
  expect(body).toMatchObject({ action: "link", studentId: "s1", code: "1111" });
  await page.getByRole("dialog").getByRole("button", { name: "إغلاق" }).last().click();

  await page.getByTestId("kid-mode").click();
  await expect(page.getByRole("button", { name: "ابدأ" })).toBeDisabled();
  await page.getByLabel(/رمز الخروج/).fill("1234");
  await page.getByRole("button", { name: "ابدأ" }).click();
  await expect(page).toHaveURL(/\/kid$/);
  expect(body).toMatchObject({ action: "enter", studentId: "s1", code: "1234", session: { refresh_token: "mock" } });
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith("-auth-token")))).toEqual([]);
  await page.getByTestId("kid-exit").click();
  await expect(page.getByRole("dialog")).toContainText("نسيت الرمز؟");
});

test("رابط الربط: لا يُستعمل إلّا بالضغط، ولا يبقى في العنوان، ثمّ كلّ ابنٍ برمزه", async ({ page }) => {
  let child: object | null = null;
  const children = [{ studentId: "s1", name: "طالب تجريبي" }, { studentId: "s2", name: "طالب ثان" }];
  const sent = await setup(page, () => screen({ mode: "LINKED", child, children }));
  await page.goto("/kid#one-time");
  await expect(page.getByRole("button", { name: "اربط الجهاز" })).toBeVisible();
  await expect(page).toHaveURL(/\/kid$/);
  expect(sent).toEqual([]);
  await page.getByRole("button", { name: "اربط الجهاز" }).click();
  await page.getByRole("button", { name: "طالب ثان" }).click();
  await page.getByLabel(/رمزك/).fill("2222");
  child = children[1]!;
  await page.getByRole("button", { name: "افتح", exact: true }).click();
  await expect(page.getByTestId("kid-screen")).toContainText("أهلاً طالب ثان");
  await expect(page.getByTestId("kid-exit")).toHaveCount(0);
  expect(sent).toEqual([{ action: "join", link: "one-time" }, { action: "open", studentId: "s2", code: "2222" }]);
});

test("جهازٌ مفصول: رسالةٌ واضحة", async ({ page }) => {
  await setup(page, () => null);
  await page.goto("/kid");
  await expect(page.getByText("هذا الجهاز غير مربوط")).toBeVisible();
});

for (const [locale, title] of [["en", "Today's portion"], ["ru", "Урок на сегодня"]] as const) {
  test(`شاشة الطالب بلغة ${locale}`, async ({ page }) => {
    await setup(page, () => screen(), locale);
    await page.goto("/kid");
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    expect(await fits(page)).toBe(true);
  });
}
