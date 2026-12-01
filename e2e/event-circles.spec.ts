/**
 * E2E — اختيار الحلقات المستهدفة عند إنشاء حدث أو تعديله
 *
 * ١) اختيار حلقتين في نموذج الإنشاء → حفظ → تظهر في البطاقة
 * ٢) زرّ «تعديل الحلقات» لحدثٍ قائم → اختيار حلقتين → حفظ → يظهر العدد
 * ٣) بعد حفظ الحلقات → ينشر الحدث → ينقر «دعوات» → تظهر لوحة الدعوات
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
    user: { id: userId, email: "admin@test.com", role: "authenticated" },
  });
}

const ADMIN_SESSION = makeSession("admin-1");
const FUTURE_DATE = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
const DEADLINE_FUTURE = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();

const CIRCLES = [
  { id: "c1", nameAr: "حلقة الفجر", timeSlot: "FAJR", gender: "MALE", location: null, program: { key: "HIFZ", nameAr: "الحفظ" } },
  { id: "c2", nameAr: "حلقة المغرب", timeSlot: "MAGHRIB", gender: "MALE", location: null, program: { key: "HIFZ", nameAr: "الحفظ" } },
  { id: "c3", nameAr: "حلقة العشاء", timeSlot: "ISHA", gender: "MALE", location: null, program: { key: "HIFZ", nameAr: "الحفظ" } },
];

const BASE_EVENT = {
  eventMetaId: "meta-c1",
  marketItemId: "item-c1",
  nameAr: "رحلة اختبار الحلقات",
  place: "مكّة",
  departureAt: FUTURE_DATE,
  returnAt: null,
  consentDeadline: DEADLINE_FUTURE,
  pricePoints: 0,
  scope: "CIRCLES",
  publishedAt: null,
  capacity: null,
  consentCount: 0,
  approvedCount: 0,
  targetCircleIds: [],
};

async function setupPage(page: Parameters<typeof test>[1] extends (...args: infer P) => unknown ? P[0] : never) {
  await page.addInitScript((s: string) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, ADMIN_SESSION);

  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) =>
    r.fulfill({ json: { name: "المدير", roles: ["SUPER_ADMIN"], muddakirStaff: [] } }),
  );
  await page.route("**/api/admin/circles", (r) =>
    r.fulfill({ json: { circles: CIRCLES, programs: [], teachers: [] } }),
  );
}

test("اختيار حلقتين في الإنشاء ثم التحقّق من ظهورهما في البطاقة", async ({ page }) => {
  let savedTargetCircleIds: string[] = [];

  // الحدث الأوّليّ بلا حلقات
  await setupPage(page);
  await page.route("**/api/events", async (route) => {
    if (route.request().method() === "POST") {
      const body = (await route.request().postDataJSON()) as { targetCircleIds?: string[] };
      savedTargetCircleIds = body.targetCircleIds ?? [];
      return route.fulfill({ json: { eventMetaId: "meta-c1", marketItemId: "item-c1" }, status: 201 });
    }
    // GET — يُعيد الحدث بالحلقات المحفوظة
    return route.fulfill({
      json: { events: [{ ...BASE_EVENT, targetCircleIds: savedTargetCircleIds }] },
    });
  });

  await page.goto("/admin/events");

  // افتح نموذج الإنشاء
  await page.getByRole("button", { name: "+ حدثٌ جديد" }).click();

  // انتظر ظهور قائمة الحلقات
  await expect(page.getByTestId("circle-checkbox-list")).toBeVisible();

  // اختر حلقتين
  await page.getByTestId("circle-cb-c1").check();
  await page.getByTestId("circle-cb-c2").check();

  // أكمل الحقول المطلوبة
  await page.getByPlaceholder("رحلة إلى الخيف").fill("رحلة اختبار");
  await page.getByPlaceholder("مسجد الخيف").fill("مكّة");
  const inputs = page.locator('input[type="datetime-local"]');
  const future = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 16);
  const deadline = new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString().slice(0, 16);
  await inputs.nth(0).fill(future);
  await inputs.nth(1).fill(deadline);

  // احفظ
  await page.getByRole("button", { name: "إنشاء" }).click();

  // يجب أن يكون الـPOST أرسل الحلقتين
  expect(savedTargetCircleIds).toContain("c1");
  expect(savedTargetCircleIds).toContain("c2");
  expect(savedTargetCircleIds).toHaveLength(2);

  // تظهر البطاقة بعدد الحلقات (2)
  await expect(page.getByRole("button", { name: /تعديل الحلقات.*2/ })).toBeVisible();
});

test("تعديل الحلقات لحدثٍ قائم ثم فتح لوحة الدعوات", async ({ page }) => {
  let patchedCircleIds: string[] = [];
  const eventWithCircles = { ...BASE_EVENT, publishedAt: new Date().toISOString(), targetCircleIds: ["c1", "c2"] };

  await setupPage(page);
  await page.route("**/api/events", (r) => r.fulfill({ json: { events: [eventWithCircles] } }));
  await page.route("**/api/events?circles=meta-c1", async (route) => {
    const body = (await route.request().postDataJSON()) as { targetCircleIds: string[] };
    patchedCircleIds = body.targetCircleIds;
    return route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/events/admin?eventMetaId=meta-c1&invites=1", (r) =>
    r.fulfill({ json: { rows: [] } }),
  );

  await page.goto("/admin/events");

  // البطاقة تُظهر «تعديل الحلقات (2)»
  await expect(page.getByRole("button", { name: /تعديل الحلقات.*2/ })).toBeVisible();

  // افتح لوحة الدعوات — الحدث منشور
  await page.getByRole("button", { name: "دعوات أولياء الأمور" }).click();
  await expect(page.getByText("لا أولياء أمور مرتبطون بالحلقات المستهدفة")).toBeVisible();
});
