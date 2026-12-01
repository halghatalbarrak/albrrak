/**
 * E2E — نظام الدعوة بالجوال
 *
 * ١) اللوحة تعرض قسم «جوال ولي الأمر متاح» لطلابٍ لديهم جوال بلا حساب
 * ٢) زرّ واتساب يُنشئ رابط PhoneInvite ويفتح wa.me
 * ٣) قسم «بلا جوال» يظهر لطلابٍ بلا جوال في طلب القيد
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

const MOCK_EVENT = {
  eventMetaId: "meta-ph1",
  marketItemId: "item-ph1",
  nameAr: "رحلة الجوال",
  place: "مكّة",
  departureAt: FUTURE_DATE,
  returnAt: null,
  consentDeadline: DEADLINE_FUTURE,
  pricePoints: 0,
  scope: "CIRCLES",
  publishedAt: new Date().toISOString(),
  capacity: null,
  consentCount: 0,
  approvedCount: 0,
};

const MOCK_INVITE_ROWS = {
  rows: [
    {
      kind: "phone",
      phone: "+966501234567",
      students: [
        { studentId: "s1", name: "عبدالله العمري", consentDecision: null },
        { studentId: "s2", name: "خالد العمري", consentDecision: null },
      ],
      invite: null,
    },
    {
      kind: "nophone",
      students: [
        { studentId: "s3", name: "أحمد الغامدي" },
      ],
    },
  ],
};

async function setupAdminWithPhonePanel(page: Parameters<typeof test>[1] extends (...args: infer P) => unknown ? P[0] : never) {
  await page.addInitScript((s: string) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, ADMIN_SESSION);

  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { name: "أحمد المدير", roles: ["SUPER_ADMIN"], muddakirStaff: [] } }),
  );
  await page.route("**/api/events", (route) =>
    route.fulfill({ json: { events: [MOCK_EVENT] } }),
  );
  await page.route("**/api/events/admin?eventMetaId=meta-ph1&invites=1", (route) =>
    route.fulfill({ json: MOCK_INVITE_ROWS }),
  );
  await page.route("**/api/events/phone-invite", async (route) => {
    if (route.request().method() === "POST") {
      return route.fulfill({ json: { token: "tok-phone-abc123", validUntil: FUTURE_DATE }, status: 201 });
    }
    return route.fulfill({ json: { ok: true } });
  });
}

test("لوحة الدعوات تعرض قسم «جوال» وقسم «بلا جوال»", async ({ page }) => {
  await setupAdminWithPhonePanel(page);
  await page.goto("/admin/events");

  // افتح لوحة الدعوات للحدث
  await page.getByText("دعوات أولياء الأمور").first().click();

  await expect(page.getByText("جوال ولي الأمر متاح (بلا حساب)")).toBeVisible();
  await expect(page.getByText("+966501234567")).toBeVisible();
  await expect(page.getByText("عبدالله العمري")).toBeVisible();
  await expect(page.getByText("بلا جوال في طلب القيد")).toBeVisible();
  await expect(page.getByText("أحمد الغامدي")).toBeVisible();
});

test("زرّ واتساب ينشئ رابط PhoneInvite ويفتح wa.me", async ({ page, context }) => {
  await setupAdminWithPhonePanel(page);

  // نعترض نوافذ الفتح الجديدة
  const newPagePromise = context.waitForEvent("page");
  await page.goto("/admin/events");
  await page.getByText("دعوات أولياء الأمور").first().click();

  // انقر زرّ واتساب
  const whatsappBtns = page.getByRole("button", { name: "واتساب" });
  await whatsappBtns.first().click();

  const newPage = await newPagePromise;
  await expect(newPage.url()).toContain("wa.me/966501234567");
  await newPage.close();
});
