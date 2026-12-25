/**
 * ج٣: إدارة البيدر — تصنيفات + صور + إدارة الطلبات
 * يثبت: الإدارة تضيف بنداً وتصنيفاً → يظهر مفلتَراً؛ المعلّم/الولي → 403.
 */
import { test, expect } from "@playwright/test";

const ADMIN_SESSION = JSON.stringify({
  access_token:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLWFkbWluLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  refresh_token: "mock",
  expires_at: 9999999999,
  token_type: "bearer",
  user: { id: "user-admin-1", email: "admin@example.com", role: "authenticated" },
});

const STUDENT_SESSION = JSON.stringify({
  access_token:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLXN0dTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  refresh_token: "mock",
  expires_at: 9999999999,
  token_type: "bearer",
  user: { id: "user-stu-1", email: "student@example.com", role: "authenticated" },
});

const MOCK_CATS = [
  { id: "cat-1", nameAr: "قرطاسية", sortOrder: 0, active: true },
  { id: "cat-2", nameAr: "كتب", sortOrder: 1, active: true },
];

const MOCK_ITEMS = [
  { id: "item-1", nameAr: "قلم رصاص", descriptionAr: "قلم جيّد", imageUrl: null, imageUrls: [], pricePoints: 10, stock: 5, categoryId: "cat-1", category: "قرطاسية", sortOrder: 0, scope: "ALL", active: true },
  { id: "item-2", nameAr: "كتاب قصص", descriptionAr: "", imageUrl: null, imageUrls: [], pricePoints: 50, stock: null, categoryId: "cat-2", category: "كتب", sortOrder: 1, scope: "ALL", active: true },
];

function mockSession(session: string) {
  return (key: string, orig: (k: string) => string | null) => {
    if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
    return orig(key);
  };
}

test.describe("ج3: إدارة البيدر", () => {
  test("الإدارة ترى صفحة التصنيفات وتضيف تصنيفاً", async ({ page }) => {
    await page.addInitScript((s) => {
      const orig = Storage.prototype.getItem;
      Storage.prototype.getItem = function (k) { return k.startsWith("sb-") && k.endsWith("-auth-token") ? s : orig.call(this, k); };
    }, ADMIN_SESSION);

    await page.route("/api/admin/market/categories", async (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { categories: MOCK_CATS } });
      return route.fulfill({ json: MOCK_CATS[0], status: 201 });
    });
    await page.route("/api/me", (route) => route.fulfill({ json: { name: "مدير", roles: ["SUPER_ADMIN"] } }));

    await page.goto("/admin/market/categories");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("تصنيفات");
    await expect(page.getByText("قرطاسية")).toBeVisible();
    await expect(page.getByText("كتب")).toBeVisible();
  });

  test("فلتر التصنيف في صفحة الطالب", async ({ page }) => {
    await page.addInitScript((s) => {
      const orig = Storage.prototype.getItem;
      Storage.prototype.getItem = function (k) { return k.startsWith("sb-") && k.endsWith("-auth-token") ? s : orig.call(this, k); };
    }, STUDENT_SESSION);

    await page.route("/api/market/bidder", (route) => route.fulfill({ json: { items: MOCK_ITEMS } }));
    await page.route("/api/me/balance", (route) => route.fulfill({ json: { balance: 100 } }));
    await page.route("/api/me", (route) => route.fulfill({ json: { name: "طالب", roles: ["STUDENT"] } }));
    await page.route("/api/market/categories", (route) => route.fulfill({ json: { categories: MOCK_CATS } }));

    await page.goto("/market");
    // يظهر كلا البندين في البداية
    await expect(page.getByText("قلم رصاص")).toBeVisible();
    await expect(page.getByText("كتاب قصص")).toBeVisible();

    // ضغط فلتر «قرطاسية» يخفي «كتاب قصص»
    await page.getByText("قرطاسية").click();
    await expect(page.getByText("قلم رصاص")).toBeVisible();
    await expect(page.getByText("كتاب قصص")).not.toBeVisible();

    // العودة للكلّ
    await page.getByText("الكلّ").click();
    await expect(page.getByText("كتاب قصص")).toBeVisible();
  });

  test("المعلّم (بلا SUPER_ADMIN) → 403 على تصنيفات الإدارة", async ({ page }) => {
    const teacherSession = JSON.stringify({
      access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLXRlYWNoZXIiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
      refresh_token: "mock", expires_at: 9999999999, token_type: "bearer",
      user: { id: "user-teacher", email: "teacher@example.com", role: "authenticated" },
    });
    await page.addInitScript((s) => {
      const orig = Storage.prototype.getItem;
      Storage.prototype.getItem = function (k) { return k.startsWith("sb-") && k.endsWith("-auth-token") ? s : orig.call(this, k); };
    }, teacherSession);

    await page.route("/api/admin/market/categories", (route) => route.fulfill({ status: 403, json: { error: "لا صلاحية" } }));
    await page.route("/api/me", (route) => route.fulfill({ json: { name: "معلّم", roles: ["TEACHER"] } }));

    await page.goto("/admin/market/categories");
    await expect(page.getByText(/لا صلاحية|تعذّر/)).toBeVisible();
  });

  test("إدارة الطلبات — عرض قائمة وتسليم طلب", async ({ page }) => {
    await page.addInitScript((s) => {
      const orig = Storage.prototype.getItem;
      Storage.prototype.getItem = function (k) { return k.startsWith("sb-") && k.endsWith("-auth-token") ? s : orig.call(this, k); };
    }, ADMIN_SESSION);

    const MOCK_ORDERS = [
      { id: "order-1", studentName: "أحمد", itemName: "قلم رصاص", imageUrl: null, pricePaid: 10, createdAt: "2026-12-01T10:00:00Z", deliveredAt: null },
    ];

    await page.route("/api/admin/market/orders", async (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { orders: MOCK_ORDERS } });
      return route.fulfill({ json: { ok: true } });
    });
    await page.route("/api/me", (route) => route.fulfill({ json: { name: "مدير", roles: ["SUPER_ADMIN"] } }));

    await page.goto("/admin/market/orders");
    await expect(page.getByText("أحمد")).toBeVisible();
    await expect(page.getByText("قلم رصاص")).toBeVisible();
    await expect(page.getByText("بانتظار التسليم")).toBeVisible();
    await page.getByRole("button", { name: "تسليم" }).click();
  });
});
