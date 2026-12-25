/**
 * E2E — قائمة الطلاب (§٤): الشارات، و«⋯» الواحد، و«سكّنه الآن»، والوصول من رابط المتابعة.
 */
import { test, expect, type Page } from "@playwright/test";

const FAKE_SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.mock",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer",
  user: { id: "user-1", email: "a@example.com", role: "authenticated" },
});
const row = (id: string, name: string, more: object = {}) => ({
  id, name, age: 12, state: "IN_MARAQI", gender: "MALE", circle: "الحلقة الأولى", guardian: "وليّ تجريبي",
  pendingPlacementId: null, enrollmentId: `e-${id}`, suspendedAt: null, program: "MARAQI", needsPlacement: false, ...more,
});
const STUDENTS = [
  row("s1", "طالب أوّل"),
  row("s2", "طالب ثانٍ", { needsPlacement: true, suspendedAt: "2026-01-01T00:00:00Z", state: "AWAITING_PACE_TEST", guardian: null, lacksGuardian: true }),
  row("s3", "طالب ثالث", { state: "WITHDRAWN", enrollmentId: null, circle: null, program: null }),
];
const EDIT = {
  id: "s1", name: "طالب أوّل", schoolStage: "ابتدائي", priorHifzAmount: null, emergencyName: "قريب", emergencyPhone: null, emergencyRelationId: null,
  idMasked: "••••1234", profile: { idType: "إقامة", familyStatus: null, entityType: null },
  options: { schoolStage: ["ابتدائي", "متوسط"], idType: ["هوية وطنية", "إقامة"], familyStatus: ["يعيش مع والديه"], entityType: ["حلقة مسجد"] },
};

async function setup(page: Page, roles = ["SUPER_ADMIN"]) {
  const sent: { url: string; method: string; body: unknown }[] = [];
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key);
    };
  }, FAKE_SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "المدير", roles } }));
  await page.route("**/api/admin/circles", (r) => r.fulfill({ json: { circles: [{ id: "c1", nameAr: "الحلقة الأولى", gender: "MALE" }, { id: "c2", nameAr: "الحلقة الثانية", gender: "MALE" }] } }));
  await page.route("**/api/admin/students?mode=*", (r) => r.fulfill({ json: { students: STUDENTS } }));
  const log = (json?: unknown) => (r: Parameters<Parameters<Page["route"]>[1]>[0]) => {
    const q = r.request();
    if (q.method() === "GET") return r.fulfill({ json });
    sent.push({ url: new URL(q.url()).pathname, method: q.method(), body: q.postDataJSON() });
    return r.fulfill({ status: 204 });
  };
  await page.route("**/api/admin/students/*", log({ student: EDIT }));
  await page.route("**/api/admin/students/*/actions", log());
  await page.route("**/api/students/s1/reveal-id", (r) => r.fulfill({ json: { nationalId: "1000001234" } }));
  return sent;
}
const rowOf = (page: Page, name: string) => page.getByTestId("student-row").filter({ hasText: name });

for (const width of [390, 1300]) {
  test(`شارات و«⋯» واحد وبلا تمريرٍ أفقيّ (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await setup(page);
    await page.goto("/admin/students");
    await expect(page.getByTestId("student-row")).toHaveCount(2); // المفصول في مرشّحه
    const second = rowOf(page, "طالب ثانٍ");
    await expect(second.getByText("+2")).toBeVisible();
    await expect(second.getByRole("link", { name: "سكّنه الآن" })).toHaveAttribute("href", "/admin/students/s2/placement");
    await expect(second.getByRole("button")).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByTestId("chip-withdrawn").click();
    await expect(page.getByTestId("student-row")).toHaveCount(1);
  });
}

test("رابط المتابعة يُظهر طالبه وحده وقائمته مفتوحة", async ({ page }) => {
  await setup(page);
  await page.goto("/admin/students?student=s2");
  await expect(page.getByTestId("student-row")).toHaveCount(1);
  await expect(page.getByRole("menuitem", { name: "رفع الإيقاف" })).toBeVisible();
  await page.getByTestId("chip-all").click();
  await expect(page.getByTestId("student-row")).toHaveCount(2);
});

test("الفصل يلزمه سببٌ وتأكيد", async ({ page }) => {
  const sent = await setup(page);
  await page.goto("/admin/students");
  await rowOf(page, "طالب أوّل").getByRole("button").click();
  await page.getByRole("menuitem", { name: "فصل" }).click();
  const go = page.getByRole("dialog").getByRole("button", { name: "فصل", exact: true });
  await expect(go).toBeDisabled();
  await page.getByRole("dialog").locator("textarea").fill("انتقال");
  await expect(go).toBeDisabled();
  await page.getByRole("checkbox").check();
  await go.click();
  await expect.poll(() => sent).toEqual([{ url: "/api/admin/students/s1/actions", method: "POST", body: { action: "expel", reason: "انتقال" } }]);
});

test("الهوية محجوبة حتى تُطلب، والتعديل يحفظ القوائم", async ({ page }) => {
  const sent = await setup(page);
  await page.goto("/admin/students");
  await rowOf(page, "طالب أوّل").getByRole("button").click();
  await page.getByRole("menuitem", { name: "تعديل البيانات" }).click();
  await expect(page.getByTestId("id-number")).toHaveText("••••1234");
  await page.getByRole("button", { name: "أظهر الرقم" }).click();
  await expect(page.getByTestId("id-number")).toHaveText("1000001234");
  await page.getByLabel("الحالة الأسرية").selectOption("يعيش مع والديه");
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect.poll(() => sent[0]?.body).toMatchObject({ idType: "إقامة", familyStatus: "يعيش مع والديه", schoolStage: "ابتدائي" });
});

test("المسجّل لا يرى إجراءات الإدارة", async ({ page }) => {
  await setup(page, ["REGISTRAR"]);
  await page.goto("/admin/students");
  await expect(rowOf(page, "طالب أوّل")).toBeVisible();
  await expect(rowOf(page, "طالب أوّل").getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "سكّنه الآن" })).toHaveCount(0);
});
