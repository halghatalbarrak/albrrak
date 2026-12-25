/**
 * ج٢: متجر البيدر — الطالب المباشر
 * يثبت: قائمة المنتجات · صفحة المنتج · زرّ الجَنْي · «طلباتي»
 */
import { test, expect } from "@playwright/test";

const MOCK_SESSION = JSON.stringify({
  access_token:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLXN0dTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  refresh_token: "mock",
  expires_at: 9999999999,
  token_type: "bearer",
  user: { id: "user-stu-1", email: "student@example.com", role: "authenticated" },
});

const MOCK_ITEMS = [
  { id: "item-1", nameAr: "قلم رصاص", descriptionAr: "قلم جيّد للكتابة", imageUrl: null, pricePoints: 10, stock: 5 },
  { id: "item-2", nameAr: "دفتر", descriptionAr: "", imageUrl: null, pricePoints: 50, stock: null },
];

test.describe("ج2: متجر البيدر — الطالب المباشر", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((session) => {
      const orig = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
        return orig.call(this, key);
      };
    }, MOCK_SESSION);
  });

  test("1) صفحة المتجر تعرض الثمار والرصيد", async ({ page }) => {
    await page.route("**/api/market/bidder**", (r) =>
      r.fulfill({ json: { items: MOCK_ITEMS, balance: 30 } })
    );
    await page.route("**/api/me/balance**", (r) =>
      r.fulfill({ json: { balance: 30 } })
    );
    await page.goto("/market");
    await expect(page.getByText("قلم رصاص")).toBeVisible({ timeout: 5000 });
    await expect(page.getByText("دفتر")).toBeVisible({ timeout: 3000 });
    await expect(page.getByText("يكفي رصيدك").first()).toBeVisible();
  });

  test("2) صفحة المنتج تعرض تفاصيله وزرّ الجَنْي مفعَّلاً", async ({ page }) => {
    await page.route("**/api/market/items/item-1", (r) =>
      r.fulfill({ json: MOCK_ITEMS[0] })
    );
    await page.route("**/api/me/balance**", (r) =>
      r.fulfill({ json: { balance: 30 } })
    );
    await page.goto("/market/item-1");
    await expect(page.locator("h2").getByText("قلم رصاص")).toBeVisible({ timeout: 5000 });
    await expect(page.getByText("قلم جيّد للكتابة")).toBeVisible();
    await expect(page.getByTestId("market-buy-btn")).toBeVisible();
    await expect(page.getByTestId("market-buy-btn")).toBeEnabled();
  });

  test("3) زرّ الجَنْي يرسل POST ويعرض رسالة النجاح", async ({ page }) => {
    let purchaseCalled = false;
    await page.route("**/api/market/items/item-1", (r) =>
      r.fulfill({ json: MOCK_ITEMS[0] })
    );
    await page.route("**/api/me/balance**", (r) =>
      r.fulfill({ json: { balance: 30 } })
    );
    await page.route("**/api/market/purchase", (r) => {
      purchaseCalled = true;
      r.fulfill({
        status: 201,
        json: { purchaseId: "p-1", itemName: "قلم رصاص", pricePaid: 10, balanceAfter: 20 },
      });
    });
    await page.goto("/market/item-1");
    await expect(page.getByTestId("market-buy-btn")).toBeEnabled({ timeout: 5000 });
    await page.getByTestId("market-buy-btn").click();
    await expect(page.getByText("جُنيَ بنجاح!")).toBeVisible({ timeout: 5000 });
    expect(purchaseCalled).toBe(true);
  });

  test("4) صفحة «طلباتي» تعرض الطلبات بحالاتها", async ({ page }) => {
    await page.route("**/api/market/orders", (r) =>
      r.fulfill({
        json: {
          orders: [
            {
              id: "p-1", itemName: "قلم رصاص", imageUrl: null, pricePaid: 10,
              createdAt: "2026-11-30T10:00:00.000Z", deliveredAt: null,
            },
            {
              id: "p-2", itemName: "دفتر", imageUrl: null, pricePaid: 50,
              createdAt: "2026-11-29T10:00:00.000Z", deliveredAt: "2026-11-30T12:00:00.000Z",
            },
          ],
        },
      })
    );
    await page.goto("/market/orders");
    await expect(page.getByText("قلم رصاص")).toBeVisible({ timeout: 5000 });
    await expect(page.getByText("بانتظار الاستلام")).toBeVisible();
    await expect(page.getByText("تمّ الاستلام")).toBeVisible();
  });
});
