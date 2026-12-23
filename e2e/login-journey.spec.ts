/**
 * رحلة الدخول كاملةً على خادمٍ وقاعدةٍ فعليّين (بيانات وهميّة): رابط ← كلمة سرّ ← دخول ← يرى صفحته.
 * خدمة الدخول وحدها وهميّة (support/fake-auth).
 */
import type { Server } from "node:http";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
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
  await expect(page.getByText(/حصّة الحفظ/).first()).toBeVisible({ timeout: 15_000 });

  // الرابط لمرّةٍ واحدة.
  const link = new URL(login.url);
  await page.goto(link.pathname + link.search);
  await expect(page.getByText("هذا الرابط استُعمِل من قبل.")).toBeVisible();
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
