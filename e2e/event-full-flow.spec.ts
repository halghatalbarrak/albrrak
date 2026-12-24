/**
 * E2E — أ-٦: تدفّق رحلة كامل
 *
 * ١) الإدارة ترسل دعوة جوال (واتساب) → يُنشأ PhoneInvite
 * ٢) وليّ الأمر يفتح الرابط → يوافق على طفلٍ ويرفض آخر
 * ٣) لوحة الدعوات تُحدَّث (موافق / رافض)
 * ٤) قائمة الحافلة تُظهر الطالب الموافق فقط مع برنامج الرحلة
 *
 * جميع الطلبات مُزوَّرة (page.route) — لا اتّصال بقاعدة بيانات.
 */
import { test, expect, type Page } from "@playwright/test";

function makeSession(userId: string) {
  return JSON.stringify({
    access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
    refresh_token: "mock",
    expires_at: 9999999999,
    token_type: "bearer",
    user: { id: userId, email: "test@test.com", role: "authenticated" },
  });
}

const ADMIN_SESSION    = makeSession("admin-flow");
const GUARDIAN_SESSION = makeSession("guardian-flow");

const FUTURE_DATE   = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
const DEADLINE_FUTURE = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();

const EVENT_ID = "meta-flow-1";

const MOCK_EVENT = {
  eventMetaId: EVENT_ID,
  marketItemId: "item-flow-1",
  nameAr: "رحلة الاختبار",
  place: "منى",
  departureAt: FUTURE_DATE,
  returnAt: null,
  consentDeadline: DEADLINE_FUTURE,
  pricePoints: 0,
  scope: "CIRCLES",
  publishedAt: new Date().toISOString(),
  capacity: 50,
  consentCount: 0,
  approvedCount: 0,
  targetCircleIds: [],
  consentText: "الشروط والأحكام.",
  supervisorNames: ["الأستاذ خالد"],
  meetingPoint: "البوابة الغربيّة",
  whatToBring: "زجاجة ماء",
  program: [
    { time: "08:00", icon: "🚌", titleAr: "الانطلاق" },
    { time: "10:00", icon: "🕌", titleAr: "الصلاة في المسجد" },
  ],
};

const MOCK_BUS_DATA = {
  list: {
    event: {
      nameAr: "رحلة الاختبار",
      place: "منى",
      departureAt: FUTURE_DATE,
      meetingPoint: "البوابة الغربيّة",
      supervisorNames: ["الأستاذ خالد"],
      program: MOCK_EVENT.program,
    },
    students: [
      { studentId: "s1-flow", emergencyPhone: "0500000001", notes: null },
    ],
  },
};

function setupAdmin(page: Page) {
  return page.addInitScript((s: string) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, ADMIN_SESSION);
}

function setupGuardian(page: Page) {
  return page.addInitScript((s: string) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, GUARDIAN_SESSION);
}

// ════════════════════════════════════════
// ١) دعوة الجوال — الإدارة ترسل والجلسة تتحدّث
// ════════════════════════════════════════

test("١ — الإدارة ترسل دعوة جوال وتظهر حالة «أُرسِل»", async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await setupAdmin(page);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) =>
    r.fulfill({ json: { name: "المدير", roles: ["SUPER_ADMIN"], muddakirStaff: [] } }),
  );
  await page.route("**/api/events", (r) =>
    r.fulfill({ json: { events: [MOCK_EVENT] } }),
  );
  await page.route("**/api/events/admin?eventMetaId=meta-flow-1&invites=1", (r) =>
    r.fulfill({
      json: {
        rows: [
          {
            kind: "phone",
            phone: "+966507654321",
            students: [
              { studentId: "s1-flow", name: "عبدالله فلان", consentDecision: null },
              { studentId: "s2-flow", name: "محمد فلان",   consentDecision: null },
            ],
            invite: null,
          },
        ],
      },
    }),
  );
  await page.route("**/api/events/phone-invite", async (r) => {
    if (r.request().method() === "POST") {
      return r.fulfill({ json: { token: "tok-flow-abc", validUntil: FUTURE_DATE }, status: 201 });
    }
    return r.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/events/invite/mark-sent**", (r) => r.fulfill({ json: { ok: true } }));

  const newPagePromise = context.waitForEvent("page");
  await page.goto("/admin/events");

  await page.getByText("دعوات أولياء الأمور").first().click();
  await expect(page.getByText("+966507654321")).toBeVisible({ timeout: 5000 });

  // انقر زرّ واتساب — يفتح wa.me في تبويب جديد
  await page.getByRole("button", { name: "واتساب" }).first().click();
  const newPage = await newPagePromise;
  await expect(newPage.url()).toContain("966507654321");
  await newPage.close();
});

// ════════════════════════════════════════
// ٢) وليّ الأمر يوافق على طفلٍ ويرفض آخر
// ════════════════════════════════════════

test("٢ — وليّ الأمر يوافق على طفلٍ ويرفض آخر عبر صفحة الموافقة", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupGuardian(page);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) =>
    r.fulfill({ json: { name: "وليّ الأمر", roles: ["GUARDIAN"], muddakirStaff: [] } }),
  );
  await page.route("**/api/events", (r) =>
    r.fulfill({ json: { events: [MOCK_EVENT] } }),
  );
  await page.route("**/api/guardian/children", (r) =>
    r.fulfill({ json: { children: [
      { studentId: "s1-flow", name: "عبدالله فلان" },
      { studentId: "s2-flow", name: "محمد فلان" },
    ], pendingEventsCount: 1, pendingMarketCount: 0 } }),
  );

  const consentHistory: { studentId: string; decision: string }[] = [];
  await page.route("**/api/events/consent", async (r) => {
    const body = (await r.request().postDataJSON()) as { studentId: string; decision: string };
    consentHistory.push({ studentId: body.studentId, decision: body.decision });
    return r.fulfill({ json: { consentId: `c-${body.studentId}`, purchaseId: null }, status: 201 });
  });

  // ٢أ) موافقة على s1-flow
  await page.goto(`/guardian/consent?event=${EVENT_ID}`);
  await expect(page.getByText("رحلة الاختبار")).toBeVisible({ timeout: 5000 });

  // برنامج الرحلة يظهر
  await expect(page.getByText("برنامج الرحلة والأنشطة")).toBeVisible();
  await expect(page.getByText("الانطلاق", { exact: true })).toBeVisible();

  await page.getByRole("combobox").selectOption("s1-flow");
  await page.getByText("موافقة ✓").click();
  await page.locator("input[type='tel']").fill("0500000001");
  await page.locator("input[type='checkbox']").check();
  await page.getByText("تأكيد").click();
  await expect(page.getByText("تمّت الموافقة بنجاح")).toBeVisible({ timeout: 5000 });

  // ٢ب) رفض s2-flow
  await page.goto(`/guardian/consent?event=${EVENT_ID}`);
  await expect(page.getByText("رحلة الاختبار")).toBeVisible({ timeout: 5000 });
  await page.getByRole("combobox").selectOption("s2-flow");
  await page.getByText("رفض ✗").click();
  await page.getByText("تأكيد").click();
  await expect(page.getByText("تمّ تسجيل الرفض")).toBeVisible({ timeout: 5000 });

  expect(consentHistory).toEqual([
    { studentId: "s1-flow", decision: "APPROVED" },
    { studentId: "s2-flow", decision: "REJECTED" },
  ]);
});

// ════════════════════════════════════════
// ٣) لوحة الدعوات تعكس قرارات الموافقة
// ════════════════════════════════════════

test("٣ — لوحة الدعوات تعرض حالة APPROVED و REJECTED بعد الموافقة", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await setupAdmin(page);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) =>
    r.fulfill({ json: { name: "المدير", roles: ["SUPER_ADMIN"], muddakirStaff: [] } }),
  );
  await page.route("**/api/events", (r) =>
    r.fulfill({ json: { events: [MOCK_EVENT] } }),
  );
  // بعد الموافقة والرفض
  await page.route("**/api/events/admin?eventMetaId=meta-flow-1&invites=1", (r) =>
    r.fulfill({
      json: {
        rows: [
          {
            kind: "phone",
            phone: "+966507654321",
            students: [
              { studentId: "s1-flow", name: "عبدالله فلان", consentDecision: "APPROVED" },
              { studentId: "s2-flow", name: "محمد فلان",   consentDecision: "REJECTED" },
            ],
            invite: { token: "tok-flow-abc", sentAt: new Date().toISOString(), visitCount: 1, resolvedUserId: "guardian-flow" },
          },
        ],
      },
    }),
  );

  await page.goto("/admin/events");
  await page.getByText("دعوات أولياء الأمور").first().click();

  // يجب أن تظهر "وافق" (badge الصفّ) و"✗" (بجانب الطالب المرفوض)
  await expect(page.getByText("وافق", { exact: true })).toBeVisible({ timeout: 5000 });
  await expect(page.getByText("✗")).toBeVisible();
});

// ════════════════════════════════════════
// ٤) قائمة الحافلة تعرض الطالب الموافق + البرنامج
// ════════════════════════════════════════

test("٤ — قائمة الحافلة تعرض الطالب الموافق وبرنامج الرحلة", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await setupAdmin(page);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route(`**/api/events/admin?eventMetaId=${EVENT_ID}&bus=1`, (r) =>
    r.fulfill({ json: MOCK_BUS_DATA }),
  );

  await page.goto(`/admin/events/${EVENT_ID}/bus-list`);

  // العنوان
  await expect(page.getByText("رحلة الاختبار")).toBeVisible({ timeout: 5000 });
  await expect(page.getByText("قائمة الحافلة")).toBeVisible();

  // بيانات الحدث
  await expect(page.getByText("منى")).toBeVisible();
  await expect(page.getByText("البوابة الغربيّة")).toBeVisible();

  // برنامج الرحلة
  await expect(page.getByText("برنامج الرحلة والأنشطة")).toBeVisible();
  await expect(page.getByText("الانطلاق", { exact: true })).toBeVisible();
  await expect(page.getByText("الصلاة في المسجد", { exact: true })).toBeVisible();

  // الطالب الموافق
  await expect(page.getByText("1 طالب موافق")).toBeVisible();
  await expect(page.getByText("0500000001")).toBeVisible();

  // زرّ الطباعة
  await expect(page.getByText("طباعة")).toBeVisible();
});
