/**
 * E2E — نظام الأحداث والرحلات
 *
 * ١) صفحة الإدارة تعرض قائمة الأحداث مع زرّ إنشاء
 * ٢) وليّ الأمر يرى الأحداث المنشورة في /guardian/events
 * ٣) صفحة الموافقة تعرض تفاصيل الحدث ونموذج الموافقة
 * ٤) صفحة الموافقة تظهر رسالة «انتهى الموعد» للحدث المنتهي
 *
 * جميع الطلبات مُزوَّرة (page.route) — لا اتّصال بقاعدة بيانات.
 */
import { test, expect } from "@playwright/test";

function makeSession(userId: string) {
  return JSON.stringify({
    access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
    refresh_token: "mock",
    expires_at: 9999999999,
    token_type: "bearer",
    user: { id: userId, email: "test@test.com", role: "authenticated" },
  });
}

const ADMIN_SESSION = makeSession("admin-1");
const GUARDIAN_SESSION = makeSession("guardian-1");

const FUTURE_DATE = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
const DEADLINE_FUTURE = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
const DEADLINE_PAST = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

const MOCK_EVENT_OPEN = {
  eventMetaId: "meta-1",
  marketItemId: "item-1",
  nameAr: "رحلة مسجد الخيف",
  place: "منى",
  departureAt: FUTURE_DATE,
  returnAt: null,
  consentDeadline: DEADLINE_FUTURE,
  pricePoints: 0,
  scope: "CIRCLES",
  publishedAt: new Date().toISOString(),
  capacity: 30,
  consentCount: 5,
  approvedCount: 3,
  consentText: "يُرجى الالتزام بالمواعيد.",
  supervisorNames: ["الأستاذ خالد"],
  meetingPoint: "البوابة الرئيسيّة",
  whatToBring: "زجاجة ماء",
};

const MOCK_EVENT_CLOSED = {
  ...MOCK_EVENT_OPEN,
  eventMetaId: "meta-2",
  nameAr: "رحلة منتهية",
  consentDeadline: DEADLINE_PAST,
};

async function setupAdminPage(page: Parameters<typeof test>[1] extends (...args: infer P) => unknown ? P[0] : never) {
  await page.addInitScript((s: string) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, ADMIN_SESSION);

  await page.route("**/api/me", (r) =>
    r.fulfill({ json: { userId: "admin-1", name: "المدير", roles: ["SUPER_ADMIN"] } }),
  );
  await page.route("**/api/events", (r) =>
    r.fulfill({ json: { events: [MOCK_EVENT_OPEN, MOCK_EVENT_CLOSED] } }),
  );
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
}

async function setupGuardianPage(page: Parameters<typeof test>[1] extends (...args: infer P) => unknown ? P[0] : never) {
  await page.addInitScript((s: string) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, GUARDIAN_SESSION);

  await page.route("**/api/me", (r) =>
    r.fulfill({ json: { userId: "guardian-1", name: "وليّ الأمر", roles: ["GUARDIAN"] } }),
  );
  await page.route("**/api/events", (r) =>
    r.fulfill({ json: { events: [MOCK_EVENT_OPEN, MOCK_EVENT_CLOSED] } }),
  );
  await page.route("**/api/guardian/children", (r) =>
    r.fulfill({ json: { children: [{ studentId: "s1", name: "محمد الابن" }], pendingEventsCount: 1, pendingMarketCount: 0 } }),
  );
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
}

// ١) صفحة الإدارة
test("١ — الإدارة ترى قائمة الأحداث وزرّ إنشاء", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await setupAdminPage(page);

  await page.goto("/admin/events");

  await expect(page.locator("h2").first()).toContainText("الأحداث");
  await expect(page.getByText("رحلة مسجد الخيف")).toBeVisible({ timeout: 5000 });
  await expect(page.getByText("رحلة منتهية")).toBeVisible();
  await expect(page.getByText("+ حدثٌ جديد")).toBeVisible();
});

// ٢) صفحة وليّ الأمر
test("٢ — وليّ الأمر يرى الأحداث المنشورة", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupGuardianPage(page);

  await page.goto("/guardian/events");

  await expect(page.getByText("رحلة مسجد الخيف")).toBeVisible({ timeout: 5000 });
  // الحدث المفتوح يعرض زرّ الموافقة (بحث بالدور تجنّباً للتعارض مع النصّ التمهيديّ)
  await expect(page.getByRole("button", { name: "سجّل موافقتك" })).toBeVisible();
  // الحدث المنتهي يعرض «انتهى الموعد»
  await expect(page.getByText("انتهى الموعد")).toBeVisible();
});

// ٣) صفحة الموافقة
test("٣ — صفحة الموافقة تعرض تفاصيل الحدث والنموذج", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupGuardianPage(page);

  await page.goto(`/guardian/consent?event=meta-1`);

  await expect(page.getByText("رحلة مسجد الخيف")).toBeVisible({ timeout: 5000 });
  await expect(page.getByText("منى")).toBeVisible();
  await expect(page.getByText("يُرجى الالتزام")).toBeVisible();
  await expect(page.getByText("موافقة ✓")).toBeVisible();
  await expect(page.getByText("رفض ✗")).toBeVisible();
});

// ٥) رابط الدعوة الشخصيّ يُدخل وليّ الأمر لصفحة الموافقة ويوافق
test("٥ — رابط الدعوة يُدخل وليّ الأمر لصفحة الموافقة ويُحدّث الحالة", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupGuardianPage(page);

  // mock: حلّ رمز الدعوة → meta-1
  await page.route("**/api/events/invite**", (r) => {
    if (r.request().method() === "GET") {
      return r.fulfill({ json: { guardianUserId: "guardian-1", eventMetaId: "meta-1" } });
    }
    return r.fallback();
  });

  let consentPosted = false;
  await page.route("**/api/events/consent", (r) => {
    consentPosted = true;
    return r.fulfill({ json: { consentId: "c2", purchaseId: null }, status: 201 });
  });

  // الدخول عبر رمز الدعوة
  await page.goto("/guardian/consent?t=mock-invite-token");

  // يجب أن تظهر تفاصيل الحدث المُحلَّل
  await expect(page.getByText("رحلة مسجد الخيف")).toBeVisible({ timeout: 5000 });
  await expect(page.getByText("موافقة ✓")).toBeVisible();

  // وليّ الأمر يوافق
  await page.getByText("موافقة ✓").click();
  await page.locator("input[type='tel']").fill("0500000002");
  await page.locator("input[type='checkbox']").check();
  await page.getByText("تأكيد").click();

  // تأكيد النجاح
  await expect(page.getByText("تمّت الموافقة بنجاح")).toBeVisible({ timeout: 5000 });
  expect(consentPosted).toBe(true);
});

// ٤) زرّ التأكيد يُرسل الطلب
test("٤ — وليّ الأمر يوافق ويُرسل الطلب", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupGuardianPage(page);

  let consentPosted = false;
  await page.route("**/api/events/consent", (r) => {
    consentPosted = true;
    return r.fulfill({ json: { consentId: "c1", purchaseId: "p1" }, status: 201 });
  });

  await page.goto(`/guardian/consent?event=meta-1`);
  await expect(page.getByText("موافقة ✓")).toBeVisible({ timeout: 5000 });

  await page.getByText("موافقة ✓").click();

  // ملء رقم الطوارئ
  await page.locator("input[type='tel']").fill("0500000001");

  // قبول الشروط
  await page.locator("input[type='checkbox']").check();

  // تأكيد
  await page.getByText("تأكيد").click();

  // انتظار رسالة النجاح
  await expect(page.getByText("تمّت الموافقة بنجاح")).toBeVisible({ timeout: 5000 });
  expect(consentPosted).toBe(true);
});
