/**
 * رحلة الموافقة كاملةً على خادمٍ وقاعدةٍ فعليّين (بيانات وهميّة، بلا تزوير لأيّ ردّ):
 * المدير ينشئ الرحلة وينشرها ← وليّ الأمر يراها ← يوافق لابنٍ ويرفض لآخر ← يراها المدير في الموافقات وقائمة الحافلة.
 */
import { PrismaClient, type AttendanceStatus } from "@prisma/client";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { isClassDay } from "../src/lib/circle-days";
import { makkahDayStart } from "../src/lib/makkah-day";
import { mint } from "./support/fake-auth";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 390, height: 844 } });
const db = new PrismaClient();
const run = Date.now().toString().slice(-7);
const DAY = 86_400_000;
const ids: Record<string, string> = {};
const events: string[] = [];

async function family(key: string, sons: string[]) {
  const students = [];
  for (const son of sons) students.push((await db.user.create({ data: { nameAsInId: `${son} ${run}`, gender: "MALE", roles: ["STUDENT"], birthDate: new Date("2014-01-01"), student: { create: {} } }, include: { student: true } })).student!.id);
  await db.user.create({ data: { nameAsInId: `وليّ ${key}`, gender: "MALE", roles: ["GUARDIAN"], authId: `consent-${key}-${run}`, guardianOf: { create: students.map((studentId) => ({ studentId })) } } });
  return students;
}

test.beforeAll(async () => {
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) throw new Error("قاعدة اختبارٍ محلّيّة فقط.");
  await db.user.create({ data: { nameAsInId: "مدير تجريبي", gender: "MALE", roles: ["SUPER_ADMIN"], authId: `consent-admin-${run}` } });
  [ids.one] = await family("one", ["سالم"]);
  [ids.big, ids.small] = await family("two", ["ناصر", "ماجد"]);
});
test.afterAll(async () => {
  await db.eventMeta.updateMany({ where: { id: { in: events } }, data: { publishedAt: null } }); // لا تظهر في اختباراتٍ أخرى
  await db.$disconnect();
});

const headers = async (who: string) => ({ authorization: `Bearer ${await mint(`consent-${who}-${run}`)}` });

async function pageAs(browser: Browser, baseURL: string | undefined, who: string): Promise<Page> {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  const authId = `consent-${who}-${run}`;
  await context.addInitScript((v: string) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith("sb-") && key.endsWith("-auth-token") ? v : orig.call(this, key);
    };
  }, JSON.stringify({ access_token: await mint(authId), refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: authId, role: "authenticated" } }));
  return context.newPage();
}

/** المدير ينشئ رحلةً وينشرها بالمسارين الفعليّين. */
async function trip(browser: Browser, baseURL: string | undefined, name: string, consentText: string, pricePoints = 0): Promise<string> {
  const admin = (await browser.newContext({ baseURL, extraHTTPHeaders: await headers("admin") })).request;
  const res = await admin.post("/api/events", { data: { nameAr: name, place: "المكتبة العامّة", pricePoints, consentText, departureAt: new Date(Date.now() + 7 * DAY), consentDeadline: new Date(Date.now() + 5 * DAY) } });
  expect(res.status(), await res.text()).toBe(201);
  const { eventMetaId } = (await res.json()) as { eventMetaId: string };
  events.push(eventMetaId);
  expect((await admin.post(`/api/events?publish=${eventMetaId}`)).status()).toBe(200);
  return eventMetaId;
}

/** من قائمة الأحداث إلى صفحة الموافقة، كما يفعل وليّ الأمر. */
async function openConsent(page: Page, name: string) {
  await page.goto("/guardian/events");
  await page.locator("div").filter({ has: page.getByRole("heading", { name }) }).filter({ has: page.getByRole("button", { name: "سجّل موافقتك" }) }).last().getByRole("button", { name: "سجّل موافقتك" }).click();
  await expect(page).toHaveURL(/\/guardian\/consent\?event=/);
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

test("ابنٌ واحد: يُعرف تلقائيّاً، ولا موافقة بلا قبول الشروط، ثمّ تصل إلى المدير وقائمة الحافلة", async ({ browser, baseURL }) => {
  const name = `رحلة المكتبة ${run}`;
  const id = await trip(browser, baseURL, name, "يلتزم المشارك بالموعد.");
  const page = await pageAs(browser, baseURL, "one");
  await openConsent(page, name);
  await expect(page.getByText(`سالم ${run}`)).toBeVisible();
  await page.locator("input[type='tel']").fill("0500000001");
  const confirm = page.getByRole("button", { name: "تأكيد" });
  await confirm.click();
  await expect(page.getByText("يجب قبول الشروط والأحكام.")).toBeVisible();
  expect(await db.eventConsent.count({ where: { eventMetaId: id } })).toBe(0);
  await page.getByRole("checkbox").check();
  await confirm.click();
  await expect(page.getByText("تمّت الموافقة بنجاح")).toBeVisible();
  expect(await db.eventConsent.findMany({ where: { eventMetaId: id } })).toMatchObject([{ studentId: ids.one, decision: "APPROVED", emergencyPhone: "0500000001", acceptedTerms: true }]);

  const admin = (await browser.newContext({ baseURL, extraHTTPHeaders: await headers("admin") })).request;
  expect(await (await admin.get(`/api/events/admin?eventMetaId=${id}`)).json()).toMatchObject({ consents: [{ studentId: ids.one, decision: "APPROVED" }] });
  expect(await (await admin.get(`/api/events/admin?eventMetaId=${id}&bus=1`)).json()).toMatchObject({ list: { students: [{ studentId: ids.one }] } });
});

test("ابنان ورحلةٌ بلا نصّ شروط: لا بدّ من الاختيار، يوافق لأحدهما ويرفض للآخر", async ({ browser, baseURL }) => {
  const name = `رحلة الحديقة ${run}`;
  const id = await trip(browser, baseURL, name, "");
  const page = await pageAs(browser, baseURL, "two");
  await openConsent(page, name);
  const son = page.getByRole("combobox", { name: "الطالب" }), confirm = page.getByRole("button", { name: "تأكيد" });
  await expect(son.getByRole("option")).toHaveCount(3);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await page.locator("input[type='tel']").fill("0500000002");
  await confirm.click();
  await expect(page.getByText("اختر الطالب.", { exact: true })).toBeVisible();
  await son.selectOption({ label: `ناصر ${run}` });
  await confirm.click();
  await expect(page.getByText("تمّت الموافقة بنجاح")).toBeVisible();

  await openConsent(page, name);
  await son.selectOption({ label: `ماجد ${run}` });
  await page.getByRole("button", { name: "رفض ✗" }).click();
  await confirm.click();
  await expect(page.getByText("تمّ تسجيل الرفض")).toBeVisible();
  const saved = await db.eventConsent.findMany({ where: { eventMetaId: id } });
  expect(Object.fromEntries(saved.map((c) => [c.studentId, c.decision]))).toEqual({ [ids.big]: "APPROVED", [ids.small]: "REJECTED" });
});

test("رحلةٌ بنقاط: رفض بعد الموافقة يعيد النقاط ويُخبر وليَّ الأمر", async ({ browser, baseURL }) => {
  const name = `رحلة البحر ${run}`;
  await trip(browser, baseURL, name, "", 15);
  const page = await pageAs(browser, baseURL, "one");
  const amounts = async () => (await db.pointTransaction.findMany({ where: { studentId: ids.one }, orderBy: { createdAt: "asc" } })).map((t) => t.amount);
  await openConsent(page, name);
  await page.locator("input[type='tel']").fill("0500000001");
  await page.getByRole("button", { name: "تأكيد" }).click();
  await expect(page.getByText("تمّت الموافقة بنجاح")).toBeVisible();
  expect(await amounts()).toEqual([-15]);
  await openConsent(page, name);
  await page.getByRole("button", { name: "رفض ✗" }).click();
  await page.getByRole("button", { name: "تأكيد" }).click();
  await expect(page.getByText("عادت النقاط كاملةً إلى رصيد ابنك: 15.")).toBeVisible();
  expect(await amounts()).toEqual([-15, 15]);
});

test("شارة حضور الابن: لكلّ حالةٍ اسمها", async ({ browser, baseURL }) => {
  const page = await pageAs(browser, baseURL, "one");
  const circle = await db.circle.create({ data: { nameAr: `حلقة ${run}`, timeSlot: "MAGHRIB", gender: "MALE" } });
  const badge = page.getByTestId(`attendance-${ids.one}`);
  await page.goto("/guardian");
  const date = makkahDayStart(new Date());
  // الجمعة والسبت والإجازات المُدخلة بلا حلقة: الشارة واحدةٌ ولو حُفظ في اليوم حضور.
  const holidays = await db.annualHoliday.count({ where: { deletedAt: null, startsOn: { lte: date }, endsOn: { gte: date } } });
  const off = holidays > 0 || !isClassDay(date.toISOString().slice(0, 10));
  await expect(badge).toHaveText(off ? "لا حلقة" : "لم يُسجَّل بعد");
  const labels: Record<AttendanceStatus, string> = {
    PRESENT: "حاضر", LATE: "متأخّر", LEFT_EARLY: "انصرف مبكّرًا", PRE_EXCUSED: "مستأذن",
    ABSENT_EXCUSED: "غائب بعذر", ABSENT_UNEXCUSED: "غائب", LEFT_NO_PERMISSION: "خرج بلا إذن",
  };
  for (const [status, label] of Object.entries(labels) as [AttendanceStatus, string][]) {
    await db.attendance.upsert({ where: { studentId_date: { studentId: ids.one, date } }, update: { status }, create: { studentId: ids.one, circleId: circle.id, date, status, recordedBy: "test" } });
    await page.goto("/guardian");
    await expect(badge).toHaveText(off ? "لا حلقة" : label);
  }
});
