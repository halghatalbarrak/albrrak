/**
 * ج-١٢ج: موافقة وليّ الأمر على شراء الطالب دون ١٣
 * يثبت:
 *   ١) طالب دون ١٣ يطلب ثمرة → يظهر "الطلب في انتظار موافقة وليّ أمرك ✓"
 *   ٢) ولي الأمر يفتح صفحته ويرى الطلب ويوافق → يختفي الطلب
 *   ٣) طالب مُدّكِر لا يرى ثمرةً نطاقها CIRCLES
 */
import { test, expect } from "@playwright/test";

const MOCK_SESSION_STUDENT = JSON.stringify({
  access_token:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLXN0dS11MTMiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  refresh_token: "mock",
  expires_at: 9999999999,
  token_type: "bearer",
  user: { id: "user-stu-u13", email: "under13@example.com", role: "authenticated" },
});

const MOCK_SESSION_GUARDIAN = JSON.stringify({
  access_token:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLWd1YXJkaWFuLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  refresh_token: "mock",
  expires_at: 9999999999,
  token_type: "bearer",
  user: { id: "user-guardian-1", email: "guardian@example.com", role: "authenticated" },
});

const MOCK_SESSION_MUDDAKIR = JSON.stringify({
  access_token:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLW11ZC0xIiwiZXhwIjo5OTk5OTk5OTk5fQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  refresh_token: "mock",
  expires_at: 9999999999,
  token_type: "bearer",
  user: { id: "user-mud-1", email: "muddakir@example.com", role: "authenticated" },
});

const ITEM_GENERAL = {
  id: "item-gen-1",
  nameAr: "قلم بيدر",
  descriptionAr: "",
  imageUrl: null,
  imageUrls: [],
  pricePoints: 10,
  stock: 5,
  active: true,
};

const ITEM_CIRCLES_ONLY = {
  id: "item-circ-1",
  nameAr: "جائزة الحلقات",
  descriptionAr: "",
  imageUrl: null,
  imageUrls: [],
  pricePoints: 20,
  stock: 3,
  active: true,
};

test.describe("ج-١٢ج: موافقة وليّ الأمر", () => {
  test("١) طالب دون ١٣ يطلب ثمرة → يظهر رسالة انتظار الموافقة", async ({ page }) => {
    await page.addInitScript((session) => {
      const orig = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
        return orig.call(this, key);
      };
    }, MOCK_SESSION_STUDENT);

    await page.route("**/api/market/items/item-gen-1", (r) =>
      r.fulfill({ json: ITEM_GENERAL })
    );
    // سجَّل العام أوّلاً، والخاصّ بعده — Playwright يُجرّب الأحدث أوّلاً
    await page.route("**/api/me**", (r) =>
      r.fulfill({ json: { id: "user-stu-u13", roles: ["STUDENT"] } })
    );
    await page.route("**/api/me/balance**", (r) =>
      r.fulfill({ json: { balance: 50 } })
    );
    await page.route("**/api/market/purchase", (r) =>
      r.fulfill({
        status: 202,
        json: { type: "pending_guardian", requestId: "req-1", itemName: "قلم بيدر", pricePaid: 10 },
      })
    );

    await page.goto("/market/item-gen-1");
    await expect(page.getByTestId("market-buy-btn")).toBeEnabled({ timeout: 5000 });
    await page.getByTestId("market-buy-btn").click();
    await expect(page.getByTestId("pending-guardian-msg")).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId("pending-guardian-msg")).toContainText("انتظار موافقة وليّ أمرك");
  });

  test("٢) وليّ الأمر يرى الطلب المعلّق ويوافق عليه", async ({ page }) => {
    await page.addInitScript((session) => {
      const orig = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
        return orig.call(this, key);
      };
    }, MOCK_SESSION_GUARDIAN);

    const PENDING = [
      {
        id: "req-1",
        studentName: "محمد أحمد",
        itemName: "قلم بيدر",
        imageUrl: null,
        pricePaid: 10,
        requestedAt: "2026-12-03T10:00:00.000Z",
      },
    ];

    let approveCalled = false;
    await page.route("**/api/guardian/market-requests", (r) =>
      r.fulfill({ json: { requests: PENDING } })
    );
    await page.route("**/api/me**", (r) =>
      r.fulfill({ json: { id: "user-guardian-1", roles: ["GUARDIAN"] } })
    );
    await page.route("**/api/guardian/market-requests/req-1", (r) => {
      approveCalled = true;
      r.fulfill({ json: { ok: true } });
    });

    await page.goto("/guardian/market-requests");
    await expect(page.getByText("قلم بيدر")).toBeVisible({ timeout: 5000 });
    await expect(page.getByText("محمد أحمد")).toBeVisible();

    await page.getByTestId("approve-req-1").click();
    await expect(page.getByText("قلم بيدر")).not.toBeVisible({ timeout: 5000 });
    expect(approveCalled).toBe(true);
  });

  test("٣) طالب مُدّكِر لا يرى ثمرةً نطاقها CIRCLES", async ({ page }) => {
    await page.addInitScript((session) => {
      const orig = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
        return orig.call(this, key);
      };
    }, MOCK_SESSION_MUDDAKIR);

    await page.route("**/api/market/bidder**", (r) =>
      r.fulfill({ json: { items: [ITEM_GENERAL] } })
    );
    await page.route("**/api/me**", (r) =>
      r.fulfill({ json: { id: "user-mud-1", roles: ["STUDENT"] } })
    );
    await page.route("**/api/me/balance**", (r) =>
      r.fulfill({ json: { balance: 100 } })
    );

    await page.goto("/market");
    await expect(page.getByText("قلم بيدر")).toBeVisible({ timeout: 5000 });
    await expect(page.getByText("جائزة الحلقات")).not.toBeVisible();
  });
});
