/**
 * E2E — اختيار الحلقات المستهدفة عند إنشاء حدث أو تعديله
 *
 * ١) اختيار «حلقات محدّدة» → حلقتان → حفظ → تظهر في البطاقة
 * ٢) زرّ «تعديل» على حدثٍ قائم → يفتح النموذج بقيمه → حلقات محدّدة محدَّدة
 * ٣) بعد حفظ → ينشر → ينقر «دعوات» → تظهر لوحة الدعوات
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
  { id: "c1", nameAr: "حلقة الفجر" },
  { id: "c2", nameAr: "حلقة المغرب" },
  { id: "c3", nameAr: "حلقة العشاء" },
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
  consentText: "",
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

test("إنشاء حدث بحلقتين محدّدتين ثم التحقّق من ظهورهما في البطاقة", async ({ page }) => {
  let savedTargetCircleIds: string[] = [];
  let eventList = [BASE_EVENT];

  await setupPage(page);
  await page.route("**/api/events", async (route) => {
    if (route.request().method() === "POST") {
      const body = (await route.request().postDataJSON()) as { targetCircleIds?: string[]; nameAr?: string };
      savedTargetCircleIds = body.targetCircleIds ?? [];
      eventList = [{ ...BASE_EVENT, nameAr: body.nameAr ?? BASE_EVENT.nameAr, targetCircleIds: savedTargetCircleIds }];
      return route.fulfill({ json: { eventMetaId: "meta-c1", marketItemId: "item-c1" }, status: 201 });
    }
    return route.fulfill({ json: { events: eventList } });
  });

  await page.goto("/admin/events");

  // افتح نموذج الإنشاء
  await page.getByRole("button", { name: "+ حدثٌ جديد" }).click();
  await expect(page.getByText("إنشاء حدث جديد")).toBeVisible();

  // اختر «حلقات محدّدة»
  await page.getByText("حلقات محدّدة").click();

  // انتظر ظهور قائمة الحلقات
  await expect(page.getByTestId("circle-checkbox-list")).toBeVisible();

  // اختر حلقتين
  await page.getByTestId("circle-cb-c1").check();
  await page.getByTestId("circle-cb-c2").check();

  // أكمل الحقول
  await page.getByPlaceholder("رحلة إلى الخيف").fill("رحلة الحلقات");
  await page.getByPlaceholder("مسجد الخيف").fill("مكّة");
  const dtInputs = page.locator('input[type="datetime-local"]');
  await dtInputs.nth(0).fill(new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 16));
  await dtInputs.nth(1).fill(new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString().slice(0, 16));

  // احفظ
  await page.getByRole("button", { name: "إنشاء" }).click();

  // يجب أن يكون POST أرسل الحلقتين
  expect(savedTargetCircleIds).toContain("c1");
  expect(savedTargetCircleIds).toContain("c2");
  expect(savedTargetCircleIds).toHaveLength(2);

  // البطاقة تُظهر الحلقتين
  await expect(page.getByText(/لحلقات:/)).toBeVisible();
});

test("زرّ «تعديل» يفتح النموذج بقيم الحدث الموجود", async ({ page }) => {
  const eventWithCircles = {
    ...BASE_EVENT,
    publishedAt: new Date().toISOString(),
    targetCircleIds: ["c1", "c2"],
  };

  await setupPage(page);
  await page.route("**/api/events", (r) => r.fulfill({ json: { events: [eventWithCircles] } }));
  await page.route("**/api/events?event=meta-c1", (r) => r.fulfill({ json: { ok: true } }));
  await page.route("**/api/events/admin?eventMetaId=meta-c1&invites=1", (r) =>
    r.fulfill({ json: { rows: [] } }),
  );

  await page.goto("/admin/events");

  // البطاقة تُظهر الحدث
  await expect(page.getByText("رحلة اختبار الحلقات")).toBeVisible();

  // زرّ «تعديل»
  await page.getByRole("button", { name: "تعديل" }).click();
  await expect(page.getByText("تعديل الحدث")).toBeVisible();

  // النموذج مملوء بقيم الحدث
  await expect(page.getByPlaceholder("رحلة إلى الخيف")).toHaveValue("رحلة اختبار الحلقات");

  // «حلقات محدّدة» محدّدة والحلقتان مؤشَّرتان
  await expect(page.getByTestId("circle-checkbox-list")).toBeVisible();
  await expect(page.getByTestId("circle-cb-c1")).toBeChecked();
  await expect(page.getByTestId("circle-cb-c2")).toBeChecked();

  // ينقر «دعوات» — الحدث منشور
  await page.getByRole("button", { name: "إلغاء" }).click();
  await page.getByRole("button", { name: "دعوات أولياء الأمور" }).click();
  await expect(page.getByText("لا أولياء أمور مرتبطون بالحلقات المستهدفة")).toBeVisible();
});
