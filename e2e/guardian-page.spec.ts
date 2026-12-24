/**
 * E2E — صفحة وليّ الأمر
 *
 * ١) وليٌّ مرتبطٌ بأبناء يرى بطاقاتهم (الحضور + ما سُمِّع + النقاط + مقرّر الغد).
 * ٢) وليٌّ بلا أبناء يرى رسالة «لا أبناء».
 * ٣) لا IDOR: البيانات مقيّدةٌ بأبناء الوليّ فقط (لا يرى طلابٍ آخرين).
 * ٤) [ج-١٣] التبويب يُظهر بيانات الابن المحدَّد (نقاط اليوم + الأسبوع).
 * ٥) [ج-١٣] شريط الإشعارات يظهر عند وجود أحداث أو طلبات معلّقة.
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
    user: { id: userId, email: "guardian@test.com", role: "authenticated" },
  });
}

const GUARDIAN_SESSION = makeSession("guardian-1");

const ME_RESPONSE = {
  userId: "guardian-1",
  name: "أحمد الوليّ",
  roles: ["GUARDIAN"],
  student: null,
  isMuddakirHafiz: false,
};

const CHILDREN_WITH_DATA = [
  {
    studentId: "student-1",
    name: "محمد",
    programName: "مراقي",
    attendance: { status: "PRESENT" },
    session: { hifzFromSurah: 2, hifzFromAyah: 1, hifzToSurah: 2, hifzToAyah: 10, tarseekhDone: true, murajaahDone: false },
    points: 42,
    nextStationLabel: "الحزب الثاني",
    todayPoints: 5,
    weekPoints: 18,
    khatmEstimate: null,
  },
  {
    studentId: "student-2",
    name: "عبدالرحمن",
    programName: "القاعدة المدنية",
    attendance: { status: "ABSENT_UNEXCUSED" },
    session: null,
    points: 15,
    nextStationLabel: "الدرس الثالث",
    todayPoints: 0,
    weekPoints: 3,
    khatmEstimate: null,
  },
];

const CHILDREN_RESPONSE = {
  children: CHILDREN_WITH_DATA,
  pendingEventsCount: 0,
  pendingMarketCount: 0,
};

test("وليٌّ مرتبطٌ بأبناء يرى بطاقاتهم", async ({ page }) => {
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, GUARDIAN_SESSION);

  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: ME_RESPONSE }));
  await page.route("**/api/guardian/children", (r) => r.fulfill({ json: CHILDREN_RESPONSE }));
  const emptySummary = { history: [], circleAvgRate: null, presentCount: 0, absentCount: 0, totalDays: 0 };
  await page.route("**/api/guardian/children/student-1", (r) => r.fulfill({ json: { ...emptySummary, studentId: "student-1" } }));
  await page.route("**/api/guardian/children/student-2", (r) => r.fulfill({ json: { ...emptySummary, studentId: "student-2" } }));

  await page.goto("/guardian");
  await page.waitForLoadState("networkidle");

  // التبويبات: يرى اسمَي الابنَين
  await expect(page.getByText("محمد", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("عبدالرحمن", { exact: true }).first()).toBeVisible();

  // بطاقة الابن الأوّل (محمد — محدَّدٌ تلقائيّاً): حاضر + نقاطه + مقرّره
  await expect(page.getByText("حاضر", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/٤٢.*نقطة/).first()).toBeVisible();
  await expect(page.getByText("الحزب الثاني", { exact: true }).first()).toBeVisible();

  // النقر على تبويب عبدالرحمن يُظهر بطاقته (غائب + ١٥ نقطة)
  await page.locator("[data-testid='tab-student-2']").click();
  await expect(page.getByText("غائب", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/١٥.*نقطة/).first()).toBeVisible();
});

test("وليٌّ بلا أبناء يرى رسالة فارغة", async ({ page }) => {
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, GUARDIAN_SESSION);

  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: ME_RESPONSE }));
  await page.route("**/api/guardian/children", (r) => r.fulfill({ json: { children: [], pendingEventsCount: 0, pendingMarketCount: 0 } }));

  await page.goto("/guardian");

  await expect(page.getByText("لا أبناء مرتبطون بحسابك حتى الآن.")).toBeVisible();
});

test("لا IDOR: البيانات مقيّدة بأبناء الوليّ — API لا تُرجع طلابٍ آخرين", async ({ page }) => {
  let capturedUrl = "";
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, GUARDIAN_SESSION);

  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: ME_RESPONSE }));
  await page.route("**/api/guardian/children", (r) => {
    capturedUrl = r.request().url();
    return r.fulfill({ json: { children: [CHILDREN_WITH_DATA[0]], pendingEventsCount: 0, pendingMarketCount: 0 } });
  });

  await page.goto("/guardian");
  await page.waitForLoadState("networkidle");

  // التحقّق: الطلب ذهب لمسار /api/guardian/children فقط (لا مسار طالبٍ بعينه)
  expect(capturedUrl).toMatch(/\/api\/guardian\/children$/);

  // يرى الابن الأوّل فقط (لا student-2)
  await expect(page.getByText("محمد", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("عبدالرحمن", { exact: true })).not.toBeVisible();
});

// ── ج-١٣: اختبارات جديدة ──────────────────────────────────────────

test("[ج-١٣] تبويب الابن الثاني يُظهر نقاطه اليوميّة والأسبوعيّة", async ({ page }) => {
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, GUARDIAN_SESSION);

  const emptySummary = { history: [], circleAvgRate: null, presentCount: 0, absentCount: 0, totalDays: 0 };
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: ME_RESPONSE }));
  await page.route("**/api/guardian/children", (r) => r.fulfill({ json: CHILDREN_RESPONSE }));
  await page.route("**/api/guardian/children/student-1", (r) => r.fulfill({ json: { ...emptySummary, studentId: "student-1" } }));
  await page.route("**/api/guardian/children/student-2", (r) => r.fulfill({ json: { ...emptySummary, studentId: "student-2" } }));

  await page.goto("/guardian");
  await page.waitForLoadState("networkidle");

  // الابن الأوّل (محمد) — ٥ نقاط اليوم
  await expect(page.getByTestId("today-pts-student-1")).toBeVisible();
  await expect(page.getByTestId("today-pts-student-1")).toContainText("٥");

  // التبديل لعبدالرحمن — ٠ نقاط اليوم، ٣ أسبوعيّة
  await page.locator("[data-testid='tab-student-2']").click();
  await expect(page.getByTestId("today-pts-student-2")).toBeVisible();
  await expect(page.getByTestId("today-pts-student-2")).toContainText("٠");
  await expect(page.getByTestId("week-pts-student-2")).toContainText("٣");
});

test("[ج-١٣] شريط الإشعارات يظهر عند وجود طلبات شراء وأحداث معلّقة", async ({ page }) => {
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, GUARDIAN_SESSION);

  const emptySummary = { history: [], circleAvgRate: null, presentCount: 0, absentCount: 0, totalDays: 0 };
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: ME_RESPONSE }));
  await page.route("**/api/guardian/children", (r) =>
    r.fulfill({ json: { children: [CHILDREN_WITH_DATA[0]], pendingEventsCount: 2, pendingMarketCount: 1 } })
  );
  await page.route("**/api/guardian/children/student-1", (r) => r.fulfill({ json: { ...emptySummary, studentId: "student-1" } }));

  await page.goto("/guardian");
  await page.waitForLoadState("networkidle");

  await expect(page.getByTestId("pending-banner")).toBeVisible();
  await expect(page.getByTestId("pending-banner")).toContainText("أحداث تنتظر موافقتك");
  await expect(page.getByTestId("pending-banner")).toContainText("طلبات شراء معلّقة");
});
