import { test, expect } from "@playwright/test";

// ═══════════════════════════════════════════════════════════════
// بيانات وهميّة
// ═══════════════════════════════════════════════════════════════
const FAKE_SESSION = JSON.stringify({
  access_token:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  refresh_token: "mock-refresh",
  expires_at: 9999999999,
  token_type: "bearer",
  user: { id: "user-1", email: "admin@example.com", role: "authenticated" },
});

const MOCK_ADMIN_ME = { name: "المشرف العام", roles: ["SUPER_ADMIN"], muddakirStaff: [] };

const MOCK_TARGET_USER = {
  id: "u-teacher-001",
  name: "أحمد المعلّم",
  phone: "+966500000001",
  email: null,
  roles: ["TEACHER"],
  isActive: true,
  isStudent: false,
  muddakirStaff: [],
  birthDate: null,
  linkedChildren: [],
  isMuddakirHafiz: false,
  isNameless: false,
};

const MOCK_GUARDIAN_USER = {
  id: "u-guardian-001",
  name: "محمد الوالد",
  phone: "+966500000002",
  email: null,
  roles: ["GUARDIAN"],
  isActive: true,
  isStudent: false,
  muddakirStaff: [],
  birthDate: "1980-01-01",
  linkedChildren: [{ id: "s-child-1", name: "عبدالله محمد" }],
  isMuddakirHafiz: false,
  isNameless: false,
};

// ═══════════════════════════════════════════════════════════════
// اختبار: SUPER_ADMIN يفتح النافذة ويعدّل الأدوار ويحفظ
// ═══════════════════════════════════════════════════════════════
test("ب-7: SUPER_ADMIN يفتح نافذة الأدوار ويضيف مُسجِّل ويحفظ", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  // وضع session مزيّف
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
      return orig.call(this, key);
    };
  }, FAKE_SESSION);

  // mock API
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) =>
    r.fulfill({ json: MOCK_ADMIN_ME }),
  );
  await page.route("**/api/admin/users", (r) =>
    r.fulfill({ json: { users: [MOCK_TARGET_USER] } }),
  );

  // التقاط طلب PATCH — هذا هو الدليل على أن الحفظ يعمل
  let patchBody: Record<string, unknown> | null = null;
  await page.route(`**/api/admin/users/${MOCK_TARGET_USER.id}`, (r) => {
    if (r.request().method() === "PATCH") {
      patchBody = JSON.parse(r.request().postData() ?? "{}") as Record<string, unknown>;
    }
    r.fulfill({ json: { ok: true } });
  });

  await page.goto("/admin/users");
  await expect(page.getByText("أحمد المعلّم")).toBeVisible({ timeout: 10_000 });

  // افتح نافذة الأدوار (الزر داخل قائمة ⋯)
  await page.locator("button[aria-label='إجراءات']").first().click();
  const rolesBtn = page.getByRole("menuitem", { name: "الأدوار" });
  await rolesBtn.click();

  // تحقّق من فتح النافذة
  await expect(page.getByText("أدوار: أحمد المعلّم")).toBeVisible({ timeout: 3_000 });

  // ب-٧ — التحقّق الجوهريّ: خانة «معلّم» مفعَّلة (غير معطَّلة)
  const teacherCheckbox = page.locator("input[type='checkbox']").filter({ hasText: "معلّم" });
  // التحقّق بـlabel الذي يحتوي الـinput
  const teacherLabel = page.locator("label", { hasText: /^معلّم$/ });
  const teacherInput = teacherLabel.locator("input[type='checkbox']");
  await expect(teacherInput).toBeEnabled({ timeout: 3_000 });
  await expect(teacherInput).toBeChecked();

  // أضف دور «مُسجِّل»
  const registrarLabel = page.locator("label", { hasText: "مُسجِّل" });
  const registrarInput = registrarLabel.locator("input[type='checkbox']");
  await expect(registrarInput).toBeEnabled();
  await registrarInput.check();

  // احفظ
  await page.getByRole("dialog").getByRole("button", { name: "حفظ" }).click();

  // تحقّق من إغلاق النافذة (بعد الحفظ)
  await expect(page.getByText("أدوار: أحمد المعلّم")).not.toBeVisible({ timeout: 5_000 });

  // تحقّق من إرسال الأدوار الصحيحة
  expect(patchBody).not.toBeNull();
  expect((patchBody as { roles: string[] }).roles).toContain("TEACHER");
  expect((patchBody as { roles: string[] }).roles).toContain("REGISTRAR");
});

// ═══════════════════════════════════════════════════════════════
// اختبار: وليّ أمر مع أبناء — الخانة معطَّلة وتظهر الأسماء
// ═══════════════════════════════════════════════════════════════
test("ب-8: نافذة أدوار وليّ الأمر — الخانة معطَّلة والأبناء مرئيّون", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
      return orig.call(this, key);
    };
  }, FAKE_SESSION);

  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: MOCK_ADMIN_ME }));
  await page.route("**/api/admin/users", (r) => r.fulfill({ json: { users: [MOCK_GUARDIAN_USER] } }));
  await page.route(`**/api/admin/users/${MOCK_GUARDIAN_USER.id}`, (r) => r.fulfill({ json: { ok: true } }));

  await page.goto("/admin/users");
  await expect(page.getByText("محمد الوالد")).toBeVisible({ timeout: 10_000 });

  // افتح قائمة ⋯ ثم نافذة الأدوار
  await page.locator("button[aria-label='إجراءات']").first().click();
  await page.getByRole("menuitem", { name: "الأدوار" }).click();

  await expect(page.getByText(/أدوار: محمد الوالد/)).toBeVisible({ timeout: 3_000 });

  // قسم المستفيدون مرئيٌّ مع اسم الابن
  await expect(page.getByText("عبدالله محمد")).toBeVisible({ timeout: 3_000 });

  // خانة «وليّ أمر» معطَّلة
  const guardianCheckbox = page.locator("label", { hasText: "وليّ أمر" }).locator("input[type='checkbox']");
  await expect(guardianCheckbox).toBeDisabled({ timeout: 3_000 });
});

// ═══════════════════════════════════════════════════════════════
// §٥ و§٦: التبويبات بأعدادها، وبقاء دور وليّ الأمر، ومُدَّكِر قائمةٌ واحدة
// ═══════════════════════════════════════════════════════════════
const NAMELESS = { ...MOCK_GUARDIAN_USER, id: "u-nameless", name: "وليّ أمر", linkedChildren: [], isNameless: true };

for (const width of [390, 1300]) {
  test(`المستخدمون: تبويباتٌ بأعدادها ونافذة الأدوار (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript((session) => {
      const orig = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key);
      };
    }, FAKE_SESSION);
    await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
    await page.route("**/api/me", (r) => r.fulfill({ json: MOCK_ADMIN_ME }));
    await page.route("**/api/admin/users", (r) => r.fulfill({ json: { users: [MOCK_TARGET_USER, MOCK_GUARDIAN_USER, NAMELESS] } }));
    const sent: unknown[] = [];
    await page.route("**/api/admin/users/*", (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ json: {} }); });

    await page.goto("/admin/users");
    await expect(page.getByTestId("tabAll")).toHaveText("الكل3");
    await expect(page.getByTestId("tabGuardians")).toHaveText("أولياء الأمور2");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    await page.getByTestId("tabNameless").click();
    await expect(page.getByTestId("user-row")).toHaveCount(1);
    await page.getByRole("button", { name: "أضف الاسم" }).click();
    await page.getByLabel("الاسم كما في الهوية").fill("اسم تجريبي");
    await page.getByRole("button", { name: "حفظ" }).click();
    await expect.poll(() => sent[0]).toEqual({ name: "اسم تجريبي" });

    // معلّمٌ يصير مشرفاً في مُدَّكِر: تُزال وظيفة الكادر بتنبيه
    await page.getByTestId("tabStaff").click();
    await page.getByTestId("user-row").getByRole("button", { name: "إجراءات" }).click();
    await page.getByRole("menuitem", { name: "الأدوار" }).click();
    await expect(page.getByTestId("muddakir-role").locator("option")).toHaveText(["لا شيء", "حافظ", "مشرف", "مختبِر", "إداري", "مدير البرنامج"]);
    await page.getByTestId("muddakir-role").selectOption("SUPERVISOR");
    await expect(page.getByText("فأُزيلت وظائف الكادر")).toBeVisible();
    await page.getByRole("button", { name: "حفظ" }).click();
    await expect.poll(() => sent[1]).toEqual({ roles: [], muddakirRoles: ["SUPERVISOR"] });

    // وليّ أمرٍ يصير معلّماً: يبقى دوره
    await page.getByTestId("tabGuardians").click();
    await page.getByTestId("user-row").filter({ hasText: "محمد الوالد" }).getByRole("button", { name: "إجراءات" }).click();
    await page.getByRole("menuitem", { name: "الأدوار" }).click();
    await page.locator("label", { hasText: /^معلّم$/ }).click();
    await page.getByRole("button", { name: "حفظ" }).click();
    await expect.poll(() => sent[2]).toEqual({ roles: ["GUARDIAN", "TEACHER"], muddakirRoles: [] });
  });
}
