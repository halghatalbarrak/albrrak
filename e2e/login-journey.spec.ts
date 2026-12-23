/**
 * رحلة الدخول كاملةً على خادمٍ وقاعدةٍ فعليّين (بيانات وهميّة): رابط ← كلمة سرّ ← دخول ← يرى صفحته.
 * خدمة الدخول وحدها وهميّة (support/fake-auth).
 */
import type { Server } from "node:http";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { mint, startFakeAuth } from "./support/fake-auth";

test.describe.configure({ mode: "serial" });
const db = new PrismaClient();
let auth: Server;
const run = Date.now().toString().slice(-7);
const HAFIZ_PHONE = `51${run}`, GUARDIAN_PHONE = `52${run}`;

test.beforeAll(async () => {
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) throw new Error("قاعدة اختبارٍ محلّيّة فقط.");
  auth = await startFakeAuth();
  await db.user.upsert({ where: { id: "journey-admin" }, update: {}, create: { id: "journey-admin", authId: "journey-admin-auth", nameAsInId: "مدير تجريبي", gender: "MALE", roles: ["SUPER_ADMIN"] } });
});
test.afterAll(async () => {
  await db.$disconnect();
  auth.closeAllConnections(); // وإلّا انتظر الإغلاقُ اتّصالاتٍ مفتوحةً للمتصفّح والخادم
  await new Promise((ok) => auth.close(ok));
});

/** يفتح الرابط، ويختار كلمة السرّ، ثمّ يدخل بجواله كما يكتبه الناس: 05… */
async function activateAndLogin(page: Page, url: string, local: string) {
  const link = new URL(url);
  await page.goto(link.pathname + link.search);
  await page.locator("input").nth(0).fill("Test-pass-1");
  await page.locator("input").nth(1).fill("Test-pass-1");
  await page.getByRole("button", { name: /حفظ/ }).click();
  await page.locator('a[href="/login"] button').click();
  await expect(page).toHaveURL(/\/login$/);
  await page.locator("input").nth(0).fill(`0${local}`);
  await page.locator("input").nth(1).fill("Test-pass-1");
  await page.getByRole("button", { name: "دخول", exact: true }).click();
}

test("الحافظ: يُضاف ← رابط ← كلمة سرّ ← دخول ← صفحة يومه", async ({ browser, baseURL }) => {
  const admin = await browser.newContext({ baseURL, extraHTTPHeaders: { authorization: `Bearer ${await mint("journey-admin-auth")}` } });
  const res = await admin.request.post("/api/muddakir/add-hafiz", { data: { name: "حافظ تجريبي", phone: `966${HAFIZ_PHONE}`, birthDate: "2000-01-01" } });
  expect(res.status(), await res.text()).toBe(201);
  const { login } = (await res.json()) as { login: { state: string; url: string } };
  expect(login.state).toBe("CREATED");

  const page = await (await browser.newContext({ baseURL })).newPage();
  await activateAndLogin(page, login.url, HAFIZ_PHONE);
  await expect(page).toHaveURL(/\/muddakir$/, { timeout: 15_000 });
  await expect(page.getByTestId("hafiz-hero")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "الحفظ الجديد" })).toBeVisible();

  // الرابط لمرّةٍ واحدة.
  const link = new URL(login.url);
  await page.goto(link.pathname + link.search);
  await expect(page.getByText("هذا الرابط استُعمِل من قبل.")).toBeVisible();
});

/** متصفّحٌ دخله مديرٌ تجريبيّ. */
async function pageAs(browser: Browser, baseURL: string | undefined, authId: string): Promise<Page> {
  const context = await browser.newContext({ baseURL });
  const session = { access_token: await mint(authId), refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: authId, role: "authenticated" } };
  await context.addInitScript((v: string) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith("sb-") && key.endsWith("-auth-token") ? v : orig.call(this, key);
    };
  }, JSON.stringify(session));
  await context.route("https://wa.me/**", (r) => r.fulfill({ body: "ok" }));
  return context.newPage();
}

/** يضغط «واتساب» أمام الاسم، ويعيد الرابط الذي في الرسالة. */
async function linkFromWhatsapp(page: Page, name: string, phone: string): Promise<string> {
  const row = page.getByTestId("login-row").filter({ hasText: name });
  await expect(row).toContainText("لم يُرسل");
  const popup = page.waitForEvent("popup");
  await row.getByRole("button", { name: "واتساب" }).click();
  const wa = await popup;
  await wa.waitForURL(/wa\.me/);
  const url = new URL(wa.url());
  expect(url.pathname).toBe(`/966${phone}`);
  const message = url.searchParams.get("text")!;
  expect(message).toContain(name);
  expect(message).toContain(`0${phone}`);
  await expect(row).toContainText("أُرسل");
  return message.match(/https?:\S+\/activate\?token=\w+/)![0];
}

test("صفحة الإرسال — مدير المُدَّكِر: حفّاظه وحدهم ← واتساب ← كلمة سرّ ← دخول ← يومه", async ({ browser, baseURL }) => {
  const phone = `53${run}`, name = `حافظ ${run}`;
  await db.user.upsert({ where: { id: "journey-manager" }, update: {}, create: { id: "journey-manager", authId: "journey-manager-auth", nameAsInId: "مدير البرنامج التجريبي", gender: "MALE" } });
  if (!(await db.muddakirStaff.count({ where: { userId: "journey-manager", endedAt: null } }))) await db.muddakirStaff.create({ data: { userId: "journey-manager", role: "MANAGER", assignedBy: "test" } });
  const program = await db.program.findUniqueOrThrow({ where: { key: "MUDDAKIR" } });
  await db.user.create({ data: { nameAsInId: name, gender: "MALE", roles: ["STUDENT"], phone: `+966${phone}`, birthDate: new Date("2000-01-01"), student: { create: { enrollments: { create: { programId: program.id } } } } } });

  const page = await pageAs(browser, baseURL, "journey-manager-auth");
  await page.goto("/admin/login-links");
  const url = await linkFromWhatsapp(page, name, phone);
  await expect(page.getByRole("tab", { name: "أولياء الأمور" })).toHaveCount(0); // لا تبويب للأولياء
  const visitor = await (await browser.newContext({ baseURL })).newPage();
  await activateAndLogin(visitor, url, phone);
  await expect(visitor).toHaveURL(/\/muddakir$/, { timeout: 15_000 });
});

test("صفحة الإرسال — المدير العام: وليّ أمرٍ ← واتساب ← كلمة سرّ ← دخول ← أبناؤه", async ({ browser, baseURL }) => {
  const phone = `54${run}`, name = `وليّ ${run}`;
  await db.user.upsert({ where: { id: "journey-tech" }, update: {}, create: { id: "journey-tech", authId: "journey-tech-auth", nameAsInId: "المدير العام التجريبي", gender: "MALE", roles: ["TECH_ADMIN"] } });
  const son = await db.user.create({ data: { nameAsInId: `ابن ${run}`, gender: "MALE", roles: ["STUDENT"], birthDate: new Date("2018-01-01"), student: { create: {} } }, include: { student: true } });
  await db.user.create({ data: { nameAsInId: name, gender: "MALE", roles: ["GUARDIAN"], phone: `+966${phone}`, guardianOf: { create: { studentId: son.student!.id } } } });

  const page = await pageAs(browser, baseURL, "journey-tech-auth");
  await page.goto("/admin/login-links");
  await page.getByRole("tab", { name: "أولياء الأمور" }).click();
  const url = await linkFromWhatsapp(page, name, phone);
  const visitor = await (await browser.newContext({ baseURL })).newPage();
  await activateAndLogin(visitor, url, phone);
  await expect(visitor).toHaveURL(/\/guardian$/, { timeout: 15_000 });
  await expect(visitor.getByText(`ابن ${run}`).first()).toBeVisible({ timeout: 15_000 });
});

test("وليّ الأمر: مسجّلٌ بلا حساب ← رابط من المدير ← كلمة سرّ ← دخول ← أبناؤه", async ({ browser, baseURL }) => {
  const guardian = await db.user.create({ data: { nameAsInId: "وليّ تجريبي", gender: "MALE", roles: ["GUARDIAN"], phone: `+966${GUARDIAN_PHONE}`, email: `u966${GUARDIAN_PHONE}@albrrak.app` } });
  const son = await db.user.create({ data: { nameAsInId: "ابن تجريبي", gender: "MALE", roles: ["STUDENT"], phone: `+966${GUARDIAN_PHONE}`, birthDate: new Date("2018-01-01"), student: { create: {} } }, include: { student: true } });
  await db.guardianLink.create({ data: { guardianId: guardian.id, studentId: son.student!.id } });

  const admin = await browser.newContext({ baseURL, extraHTTPHeaders: { authorization: `Bearer ${await mint("journey-admin-auth")}` } });
  const res = await admin.request.post("/api/admin/users/reset", { data: { userId: guardian.id } });
  expect(res.status(), await res.text()).toBe(200);

  const page = await (await browser.newContext({ baseURL })).newPage();
  await activateAndLogin(page, ((await res.json()) as { activationUrl: string }).activationUrl, GUARDIAN_PHONE);
  await expect(page).toHaveURL(/\/guardian$/, { timeout: 15_000 });
  await expect(page.getByText("ابن تجريبي").first()).toBeVisible({ timeout: 15_000 });
});
