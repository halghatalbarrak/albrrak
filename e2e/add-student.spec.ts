/**
 * E2E — صفحة إضافة طالب (§٧): الحقول، والتسكين بحسب البرنامج، ورابط التفعيل بعد الحفظ.
 */
import { test, expect, type Page } from "@playwright/test";

const FAKE_SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLXRlYWNoZXIiLCJleHAiOjk5OTk5OTk5OTl9.mock",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer",
  user: { id: "user-teacher", email: "t@t.com", role: "authenticated" },
});
const FORM = {
  circles: [{ id: "c1", nameAr: "الحلقة الأولى", teacher: "معلّم تجريبي", timeSlot: "ASR" }, { id: "c2", nameAr: "الحلقة الثانية", teacher: null, timeSlot: "ISHA" }],
  programs: [{ id: "p1", key: "MARAQI", nameAr: "مراقي" }, { id: "p2", key: "QAIDAH_MADANIYYAH", nameAr: "القاعدة المدنية" }],
  lessons: [{ id: "l1", nameAr: "الدرس الأوّل", chapterName: "الباب الأوّل" }, { id: "l2", nameAr: "الدرس الثاني", chapterName: "الباب الأوّل" }],
  nationalities: [{ id: "n1", nameAr: "السعودية" }],
  schoolStages: [{ id: "s1", nameAr: "ابتدائي" }],
  profile: { idType: ["هوية وطنية", "بلا هوية"], familyStatus: ["يعيش مع والديه"], entityType: ["حلقة مسجد"] },
};
const URL_TEXT = "https://example.test/activate?token=demo";
const RESULT = { studentId: "s9", duplicate: false, links: [{ who: "GUARDIAN", name: "وليّ تجريبي", phone: "+966500000001", url: URL_TEXT, state: "CREATED" }] };

async function setup(page: Page, form: unknown = FORM, reply: { status: number; json: unknown } = { status: 201, json: RESULT }) {
  const sent: Record<string, unknown>[] = [];
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key);
    };
  }, FAKE_SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "معلّم", roles: ["TEACHER"] } }));
  await page.route("**/api/students/new", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: form });
    sent.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill(reply);
  });
  return sent;
}

async function fillBasics(page: Page) {
  await page.getByTestId("f-nameAsInId").fill("طالب تجريبي");
  await page.getByTestId("f-birthDate").fill("2017-01-01");
  await page.getByTestId("f-schoolStageId").selectOption("s1");
  await page.getByTestId("f-guardianName").fill("وليّ تجريبي");
  await page.getByTestId("f-guardianPhone").fill("500000001");
}

for (const width of [390, 1280]) {
  test(`مراقي: يحفظ ثمّ يعرض رابط التفعيل بواتساب (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const sent = await setup(page);
    await page.goto("/admin/students/new?circle=c1");
    await fillBasics(page);
    await page.getByTestId("f-nationalId").fill("1000000000");
    await page.getByTestId("surah-select").selectOption("97");
    await expect(page.getByText("دون 13 سنة")).toBeVisible();
    await page.getByTestId("new-student-submit").click();

    const link = page.getByTestId("link-GUARDIAN");
    await expect(link).toContainText(URL_TEXT);
    const wa = await link.getByRole("link", { name: "أرسله بواتساب" }).getAttribute("href");
    await expect(link.getByRole("link", { name: /^اتصال/ })).toHaveAttribute("href", "tel:+966500000001");
    expect(wa).toContain("https://wa.me/966500000001?text=");
    expect(decodeURIComponent(wa!)).toContain(URL_TEXT);
    expect(sent[0]).toMatchObject({ circleId: "c1", programId: "p1", reachedSurah: 97, nationalId: "1000000000", familyStatus: "يعيش مع والديه", entityType: "حلقة مسجد" });
  });
}

test("القاعدة المدنية: الدرس الحاليّ بدل السورة، و«بلا هوية» لا تطلب رقماً", async ({ page }) => {
  const sent = await setup(page);
  await page.goto("/admin/students/new?circle=c1");
  await fillBasics(page);
  await page.getByTestId("f-idType").selectOption("بلا هوية");
  await expect(page.getByTestId("f-nationalId")).toBeDisabled();
  await page.getByTestId("f-programId-p2").click();
  await expect(page.getByTestId("surah-select")).toHaveCount(0);
  await page.getByTestId("f-currentLessonId").selectOption("l2");
  await page.getByTestId("new-student-submit").click();
  await expect(page.getByTestId("student-added")).toBeVisible();
  expect(sent[0]).toMatchObject({ programId: "p2", currentLessonId: "l2", idType: "بلا هوية" });
});

test("رفض الخادم يظهر برسالته، والمكتوب لا يضيع", async ({ page }) => {
  await setup(page, FORM, { status: 400, json: { error: "رقم الهوية غير صحيح." } });
  await page.goto("/admin/students/new?circle=c1");
  await fillBasics(page);
  await page.getByTestId("f-nationalId").fill("123");
  await page.getByTestId("new-student-submit").click();
  await expect(page.getByRole("alert").filter({ hasText: "رقم الهوية غير صحيح." })).toBeVisible();
  await expect(page.getByTestId("f-nameAsInId")).toHaveValue("طالب تجريبي");
});

test("قبل ترحيل القوائم: تختفي الحقول الثلاثة ويعمل النموذج", async ({ page }) => {
  await setup(page, { ...FORM, profile: null });
  await page.goto("/admin/students/new?circle=c1");
  await expect(page.getByTestId("f-idType")).toHaveCount(0);
  await expect(page.getByTestId("f-familyStatus")).toHaveCount(0);
  await fillBasics(page);
  await page.getByTestId("new-student-submit").click();
  await expect(page.getByTestId("student-added")).toBeVisible();
});

test("زرّ «إضافة طالب» في الشاشة الموحّدة يفتح الصفحة بالحلقة نفسها", async ({ page }) => {
  await setup(page);
  await page.route("**/api/attendance/circles", (r) => r.fulfill({ json: { circles: [{ id: "c1", nameAr: "الحلقة الأولى" }, { id: "c2", nameAr: "الحلقة الثانية" }] } }));
  await page.route("**/api/economy/grant", (r) => r.fulfill({ json: { items: [] } }));
  await page.route("**/api/circles/*/unified**", (r) => r.fulfill({ json: { students: [], absentDefault: false } }));
  await page.goto("/admin/unified?circle=c2");
  await page.getByTestId("add-student-btn").click();
  await expect(page.getByTestId("f-circleId")).toHaveValue("c2");
});
