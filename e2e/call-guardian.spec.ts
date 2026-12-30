/** زرّ «اتصال» بوليّ الأمر بجانب كلّ زرّ مراسلةٍ له. بيانات وهميّة، بلا قاعدة. */
import { expect, test, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const father = { name: "عبدالله التجريبي", relation: "الأب", phone: "0500000001" };
const brother = { name: "سالم التجريبي", relation: "الأخ", phone: "+966500000002" };
const follow = (id: string, name: string, more: object) =>
  ({ studentId: id, name, circleName: "حلقة تجريبية", code: "ABSENT_CONSECUTIVE", guardianPhone: "966500000001", hasGuardian: true, gender: "MALE", days: 4, khatm: null, followed: null, call: [father], ...more });
const HOME = {
  today: "2026-12-23", now: "2026-12-23T14:45:00.000Z", monthDays: ["2026-12-23"],
  deadline: { delayMinutes: 60, slotEnds: { ASR: "17:30", MAGHRIB: "19:30", ISHA: "21:30" }, circleEnds: {} },
  uploads: [], circles: [], comparison: { week: [], month: [] }, followUpTotal: 3,
  followUp: [
    follow("s1", "طالب بوليّ واحد", {}),
    follow("s2", "طالب بوليّين", { code: "NO_HIFZ_PROGRESS", days: 12, call: [father, brother, { name: "بلا رقم", relation: "العم", phone: "123" }] }),
    follow("s3", "طالب بلا رقم", { guardianPhone: null, call: [] }),
  ],
  kpis: { students: 3, newThisMonth: 0, circles: 1, present: 0, recorded: 0, attendancePct: 0, avgAttendancePct: 0, mastered: 0, hifzFaces: 0, reviewFaces: 0, notUploaded: [], requests: { applications: 0, deliveries: 0, gifts: 0, approvals: 0 }, points: 0, pointsSpent: 0 },
  khatmah: [], programs: { maraqi: 0, qaidah: 0, awaitingTest: 0, completed: 0, avgAge: null, withGuardian: 0, juz: 0 },
  stars: [], event: null, requests: [], notes: [], week: [], market: { toDeliver: 0, awaitingGuardian: 0, spentThisWeek: 0, soldOut: 0 },
};

async function open(page: Page, url: string, locale: string, role = "SUPER_ADMIN") {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key);
    };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مدير تجريبي", roles: [role], muddakirStaff: [] } }));
  await page.route("**/api/admin/home", (r) => r.fulfill({ json: HOME }));
  await page.goto(url);
}
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

for (const [locale, call, title, relation] of [["ar", "اتصال", "بمن تتصل؟", "الأب"], ["en", "Call", "Who do you want to call?", "Father"], ["ru", "Позвонить", "Кому позвонить?", "Отец"]] as const) {
  test(`الرئيسية (${locale}): وليٌّ واحد يُتّصل به فوراً، وأكثر يُختار بالاسم والصلة، وبلا رقمٍ لا زرّ`, async ({ page }) => {
    await open(page, "/admin", locale);
    const direct = page.getByRole("link", { name: new RegExp(`^${call}`) });
    await expect(direct).toHaveCount(1, { timeout: 10_000 });
    await expect(direct).toHaveAttribute("href", "tel:+966500000001");
    expect((await direct.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const pick = page.getByRole("button", { name: call, exact: true });
    await expect(pick).toHaveCount(1);
    await fits(page);
    await pick.scrollIntoViewIfNeeded();
    await shot(page, `home-${locale}`);
    await pick.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(title);
    await expect(dialog.getByRole("link")).toHaveCount(2);
    await expect(dialog.getByRole("link", { name: "عبدالله" })).toContainText(relation);
    await expect(dialog.getByRole("link", { name: "سالم" })).toHaveAttribute("href", "tel:+966500000002");
    await shot(page, `pick-${locale}`);
  });
}

test("روابط الدخول: «اتصال» في تبويب أولياء الأمور وحده، ولا يظهر لمن لا زرّ واتساب له", async ({ page }) => {
  const row = (userId: string, name: string, more: object = {}) => ({ userId, name, phone: "+966500000001", status: "NOT_SENT", block: null, sentAt: null, sentBy: null, expired: false, activated: false, ...more });
  await page.route("**/api/admin/login-links**", (r) => {
    const tab = new URL(r.request().url()).searchParams.get("tab") ?? "HAFIZ";
    return r.fulfill({ json: { tabs: ["HAFIZ", "GUARDIAN"], tab, rows: [row("u1", "اسم تجريبي"), row("u2", "بلا رقم", { phone: null, block: "NO_PHONE" }), row("u3", "معطّل", { block: "DISABLED" })] } });
  });
  await open(page, "/admin/login-links", "ar", "TECH_ADMIN");
  await expect(page.getByTestId("login-row")).toHaveCount(3, { timeout: 10_000 });
  await expect(page.getByRole("link", { name: /^اتصال/ })).toHaveCount(0);
  await page.getByRole("tab", { name: "أولياء الأمور" }).click();
  await expect(page.getByRole("link", { name: /^اتصال/ })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "اتصال بوليّ الأمر: اسم تجريبي" })).toHaveAttribute("href", "tel:+966500000001");
  await fits(page);
  await shot(page, "login-links");
});

test("دعوات الفعاليات: «اتصال» بجانب واتساب، ولا يظهر لمن بلا رقم", async ({ page }) => {
  const soon = new Date(Date.now() + 5 * 86_400_000).toISOString();
  const child = (studentId: string, name: string) => ({ studentId, name, consentDecision: null });
  await page.route("**/api/events", (r) => r.fulfill({ json: { events: [{ eventMetaId: "m1", marketItemId: "i1", nameAr: "رحلة تجريبية", place: "مكّة", departureAt: soon, returnAt: null, consentDeadline: soon, pricePoints: 0, scope: "CIRCLES", publishedAt: soon, capacity: null, consentCount: 0, approvedCount: 0 }] } }));
  await page.route("**/api/events/admin?eventMetaId=m1&invites=1", (r) => r.fulfill({ json: { rows: [
    { kind: "phone", phone: "+966500000003", students: [child("s1", "طالب أول")], invite: null },
    { kind: "account", guardianUserId: "g1", guardianName: "وليّ أول", guardianPhone: "+966500000004", children: [child("s2", "طالب ثان")], invite: null },
    { kind: "account", guardianUserId: "g2", guardianName: "وليّ بلا رقم", guardianPhone: null, children: [child("s3", "طالب ثالث")], invite: null },
  ] } }));
  await open(page, "/admin/events", "ar");
  await page.getByText("دعوات أولياء الأمور").first().click({ timeout: 10_000 });
  const calls = page.getByRole("link", { name: /^اتصال/ });
  await expect(calls).toHaveCount(2);
  await expect(calls.nth(0)).toHaveAttribute("href", "tel:+966500000003");
  await expect(calls.nth(1)).toHaveAttribute("href", "tel:+966500000004");
  await calls.nth(1).scrollIntoViewIfNeeded();
  await shot(page, "invites");
});
