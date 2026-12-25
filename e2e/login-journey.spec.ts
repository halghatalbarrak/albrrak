/**
 * رحلة الدخول كاملةً على خادمٍ وقاعدةٍ فعليّين (بيانات وهميّة): رابط ← كلمة سرّ ← دخول ← يرى صفحته.
 * خدمة الدخول وحدها وهميّة (support/fake-auth).
 */
import type { Server } from "node:http";
import { PrismaClient, type Role } from "@prisma/client";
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

// ── كلّ دورٍ يدخل من صفحة الدخول فيفتح على صفحته، وكذلك حين يفتح التطبيق المثبَّت («/») ──
const ROLE_PAGES: { who: string; roles: Role[]; student?: boolean; hafiz?: boolean; staff?: "SUPERVISOR"; path: string; links?: string[] }[] = [
  { who: "المشرف العام", roles: ["SUPER_ADMIN"], path: "/admin" },
  { who: "المشرف العام بدور طالبٍ بلا سجلّ", roles: ["SUPER_ADMIN", "STUDENT"], path: "/admin" },
  { who: "المدير التقنيّ", roles: ["TECH_ADMIN"], path: "/admin" },
  { who: "مدير الحلقات", roles: ["CIRCLE_MANAGER"], path: "/admin" },
  { who: "المعلّم", roles: ["TEACHER"], path: "/admin/unified" },
  { who: "مشرف المُدَّكِر", roles: [], staff: "SUPERVISOR", path: "/admin/muddakir" },
  { who: "وليّ الأمر", roles: ["GUARDIAN"], path: "/guardian" },
  { who: "الطالب", roles: ["STUDENT"], student: true, path: "/me" },
  { who: "الحافظ", roles: ["STUDENT"], student: true, hafiz: true, path: "/muddakir" },
  { who: "مشرفٌ عامٌّ ومعلّمٌ ووليّ أمر", roles: ["GUARDIAN", "TEACHER", "SUPER_ADMIN"], path: "/admin", links: ["/admin", "/admin/unified", "/guardian"] },
];

for (const [i, r] of ROLE_PAGES.entries()) {
  test(`${r.who} يفتح على ${r.path}`, async ({ browser, baseURL }) => {
    const phone = `56${i}${run.slice(1)}`, email = `u966${phone}@albrrak.app`;
    const api = new URL("/auth/v1/", process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://localhost:54321");
    const { id: authId } = (await (await fetch(new URL("admin/users", api), { method: "POST", body: JSON.stringify({ email }) })).json()) as { id: string };
    await fetch(new URL(`admin/users/${authId}`, api), { method: "PUT", body: JSON.stringify({ password: "Test-pass-1" }) });
    const program = await db.program.findUniqueOrThrow({ where: { key: "MUDDAKIR" } });
    const user = await db.user.create({ data: {
      authId, email, nameAsInId: `حساب تجريبي ${i}`, gender: "MALE", roles: r.roles, phone: `+966${phone}`, birthDate: new Date("2000-01-01"),
      ...(r.student && { student: { create: r.hafiz ? { enrollments: { create: { programId: program.id } } } : {} } }),
    } });
    if (r.staff) await db.muddakirStaff.create({ data: { userId: user.id, role: r.staff, assignedBy: "test" } });

    const page = await (await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, serviceWorkers: "block" })).newPage();
    await page.goto("/login");
    await page.locator("input").nth(0).fill(`0${phone}`);
    await page.locator("input").nth(1).fill("Test-pass-1");
    await page.getByRole("button", { name: "دخول", exact: true }).click();
    const own = (url: URL) => url.pathname === r.path;
    await expect(page).toHaveURL(own, { timeout: 15_000 });

    await page.goto("/");
    await expect(page).toHaveURL(own, { timeout: 15_000 });
    if (r.hafiz) return; // قائمته وشاشته مختبَرتان في رحلة الحافظ أعلاه (تلزمهما خطّته)
    await expect(page.locator(".appshell-aside nav a").first()).toBeAttached({ timeout: 15_000 });
    await page.waitForLoadState("networkidle");
    await expect(page.locator('a[href="/me"]')).toHaveCount(r.student ? 1 : 0); // «صفحتي» لصاحب السجلّ وحده
    await expect(page.getByText("لا سجلّ طالبٍ مرتبطٌ بحسابك")).toHaveCount(0);

    const links = page.getByTestId("role-switcher").getByRole("link");
    expect(await links.evaluateAll((a) => a.map((x) => x.getAttribute("href")))).toEqual(r.links ?? []);
    if (r.links) {
      await links.last().click();
      await expect(page).toHaveURL((url) => url.pathname === r.links!.at(-1), { timeout: 15_000 });
      await expect(links).toHaveCount(r.links.length); // ومنها يعود
    }

    if (!r.student) { // الرابط القديم المحفوظ عنده يعيده إلى صفحته
      await page.goto("/me");
      await expect(page).toHaveURL(own, { timeout: 15_000 });
    }
  });
}

// ── الدخول مرّةً واحدة: يُغلَق التطبيق ويُفتح فيصل إلى صفحته، ولا ينتهي إلّا بزرّ «الخروج» ──
test("يدخل، ثمّ يغلق ويفتح: يصل إلى صفحته بلا طلب دخول، حتّى تنتهي مهلة الرمز أو تنقطع الشبكة", async ({ browser, baseURL }) => {
  const phone = `57${run}`, email = `u966${phone}@albrrak.app`;
  const api = new URL("/auth/v1/", process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://localhost:54321");
  const { id: authId } = (await (await fetch(new URL("admin/users", api), { method: "POST", body: JSON.stringify({ email }) })).json()) as { id: string };
  await fetch(new URL(`admin/users/${authId}`, api), { method: "PUT", body: JSON.stringify({ password: "Test-pass-1" }) });
  await db.user.create({ data: { authId, email, nameAsInId: "وليّ تجريبي", gender: "MALE", roles: ["GUARDIAN"], phone: `+966${phone}` } });
  const open = async (state?: Awaited<ReturnType<typeof saved>>) => (await browser.newContext({ baseURL, storageState: state, serviceWorkers: "block" })).newPage();
  const saved = (p: Page) => p.context().storageState();

  let page = await open();
  await page.goto("/login");
  await page.locator("input").nth(0).fill(`0${phone}`);
  await page.locator("input").nth(1).fill("Test-pass-1");
  await page.getByRole("button", { name: "دخول", exact: true }).click();
  await expect(page).toHaveURL(/\/guardian$/, { timeout: 15_000 });
  const state = await saved(page);
  expect(JSON.stringify(state)).not.toContain("Test-pass-1"); // كلمة السرّ لا تُحفظ
  await page.context().close();

  for (const path of ["/", "/login"]) {
    page = await open(state);
    let form = false;
    page.on("framenavigated", () => { void page.locator("form").count().then((n) => { form ||= n > 0; }, () => null); });
    await page.goto(path);
    await expect(page).toHaveURL(/\/guardian$/, { timeout: 15_000 });
    expect(form).toBe(false);
    await page.context().close();
  }

  // بعد أيّام: انتهى الرمز القصير، والشبكة لم تصل حين فُتح التطبيق.
  const item = state.origins[0]!.localStorage.find((x) => x.name.endsWith("-auth-token"))!;
  item.value = JSON.stringify({ ...(JSON.parse(item.value) as object), expires_at: 1, expires_in: 0 });
  page = await open(state);
  await page.route("**/auth/v1/token**", (r) => r.fulfill({ status: 503, json: {} }));
  await page.goto("/login");
  await expect(page.getByRole("status")).toContainText("جارٍ فتح صفحتك");
  await expect(page.locator("form")).toHaveCount(0);
  await page.unroute("**/auth/v1/token**");
  await expect(page).toHaveURL(/\/guardian$/, { timeout: 20_000 });

  await page.getByRole("button", { name: "الخروج" }).click();
  await expect(page).toHaveURL(/\/login$/, { timeout: 15_000 });
  await expect(page.locator("form")).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "الدخول" }).or(page.locator('a[href="/login"]')).first()).toBeVisible();
});

test("الخروج من القائمة في أيّ صفحة", async ({ browser, baseURL }) => {
  const page = await (await browser.newContext({ baseURL })).newPage();
  const key = `sb-${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://localhost:54321").hostname.split(".")[0]}-auth-token`;
  await page.goto("/offline.html");
  await page.evaluate(([k, v]) => localStorage.setItem(k!, v!), [key, JSON.stringify({ access_token: await mint("journey-admin-auth"), refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "journey-admin-auth" } })]);
  await page.goto("/admin");
  await page.getByRole("button", { name: "الخروج" }).click();
  await expect(page).toHaveURL(/\/login$/, { timeout: 15_000 });
  await expect(page.locator("form")).toBeVisible();
});
