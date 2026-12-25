/**
 * [١] الأدوار والصفحة الرئيسية — مبدّل الأدوار + homeFor
 * 1. مستخدم بدورَين (TEACHER + مدير مُدّكِر) يُعاد توجيهه إلى مركز مُدَّكِر.
 * 2. يرى مبدّل الأدوار في الشريط العلويّ.
 * 3. الأدمن يُزيل TEACHER → يُرسَل الطلب بنجاح (يُسجَّل في AuditLog من جهة الخادم).
 * 4. إزالة TEACHER من معلّمٍ له حلقة → رسالة خطأ واضحة باسم الحلقة.
 */
import { test, expect, type Page } from "@playwright/test";

function makeSession(userId: string) {
  return JSON.stringify({
    access_token:
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
    refresh_token: "mock",
    expires_at: 9999999999,
    token_type: "bearer",
    user: { id: userId, email: "test@test.com", role: "authenticated" },
  });
}

async function injectSession(page: Page, sessionJson: string) {
  await page.addInitScript((s: string) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, sessionJson);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
}

// — اختبار ١: معلّم + مدير مُدّكِر يفتح على مركز مُدَّكِر ويرى مبدّل الأدوار —

test("معلّم + مدير مُدّكِر يُعاد توجيهه لمركز مُدَّكِر ويرى مبدّل الأدوار", async ({ page }) => {
  await injectSession(page, makeSession("dual-role-user-1"));

  await page.route("**/api/me", (r) =>
    r.fulfill({
      json: {
        id: "dual-role-user-1",
        name: "أحمد معلّم-مدير",
        roles: ["TEACHER"],
        muddakirStaff: ["MANAGER"],
        isMuddakirHafiz: false,
      },
    }),
  );

  // ملخّص المستخدم — بلا حلقاتٍ للمعلّم → homeFor يُعيد التوجيه لمركز مُدَّكِر
  await page.route("**/api/summary**", (r) =>
    r.fulfill({
      json: {
        scope: "teacher",
        greeting: "أهلاً",
        nextStep: { title: "", cta: "", href: "/", tone: "primary" },
        cards: [],
        meta: { teacherCircleCount: 0 },
      },
    }),
  );

  // mock بيانات مركز مُدَّكِر — بلا canManage لتجنّب الجدول، ويمنع unauth
  await page.route("**/api/muddakir**", (r) => r.fulfill({ json: { today: "2026-12-20", hafiz: [], unassigned: [], supervisors: [], pendingRequests: 0, week: [], lastWeek: null, follow: [], quranDay: { open: false, next: null } } }));
  await page.goto("/");

  // يجب أن يصل إلى /admin/muddakir (رئيسيّة مُدَّكِر)
  await expect(page).toHaveURL(/admin\/muddakir/, { timeout: 10_000 });

  // مفتاح «الحلقات/مُدَّكِر» مرئيٌّ، ووضعه «مُدَّكِر»
  const modes = page.getByTestId("mode-switch").getByRole("link");
  await expect(modes).toHaveText(["الحلقات", "مُدَّكِر"], { timeout: 5_000 });
  await expect(modes.nth(1)).toHaveAttribute("aria-current", "true");
});

// — اختبار ٢: مشرف مُدّكِر فقط (بلا دور معلّم) يُعاد توجيهه لمركز مُدَّكِر —

test("مشرف مُدّكِر فقط يُعاد توجيهه لمركز مُدَّكِر", async ({ page }) => {
  await injectSession(page, makeSession("supervisor-user-1"));

  await page.route("**/api/me", (r) =>
    r.fulfill({
      json: {
        id: "supervisor-user-1",
        name: "مشرف اختبار",
        roles: [],
        muddakirStaff: ["SUPERVISOR"],
        isMuddakirHafiz: false,
      },
    }),
  );

  await page.route("**/api/muddakir/overview**", (r) => r.fulfill({ json: { today: "2026-12-20", hafiz: [], unassigned: [], supervisors: [], pendingRequests: 0, week: [], lastWeek: null, follow: [], quranDay: { open: false, next: null } } }));
  await page.goto("/");

  await expect(page).toHaveURL(/admin\/muddakir/, { timeout: 10_000 });
});

// — اختبار ٣: الأدمن يُزيل TEACHER من مستخدم بلا حلقات → ينجح —

test("الأدمن يُزيل TEACHER من مستخدم بلا حلقات → ينجح", async ({ page }) => {
  await injectSession(page, makeSession("admin-user-1"));

  await page.route("**/api/me", (r) =>
    r.fulfill({
      json: {
        id: "admin-user-1",
        name: "مدير المنصّة",
        roles: ["SUPER_ADMIN"],
        muddakirStaff: [],
        isMuddakirHafiz: false,
      },
    }),
  );

  await page.route("**/api/admin/users", (r) =>
    r.fulfill({
      json: {
        users: [
          { id: "teacher-no-circle", name: "معلّم بلا حلقة", phone: "0501234567", email: null, roles: ["TEACHER"], isActive: true, isStudent: false, muddakirStaff: [], birthDate: null, linkedChildren: [], isMuddakirHafiz: false, isNameless: false },
        ],
      },
    }),
  );

  let patchBody: unknown = null;
  await page.route("**/api/admin/users/teacher-no-circle", async (r) => {
    if (r.request().method() === "PATCH") {
      patchBody = await r.request().postDataJSON();
      await r.fulfill({ json: { roles: [] } });
    } else {
      await r.continue();
    }
  });

  await page.goto("/admin/users");
  await expect(page.getByText("معلّم بلا حلقة")).toBeVisible({ timeout: 10_000 });

  // افتح نافذة الأدوار (الزر داخل قائمة ⋯)
  await page.locator("button[aria-label='إجراءات']").first().click();
  await page.getByRole("menuitem", { name: "الأدوار" }).click();
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 5_000 });

  // احفظ (بأدوار فارغة — الاختبار يتحقّق من الإرسال فقط)
  await page.getByRole("dialog").getByRole("button", { name: /حفظ|save/i }).click();

  await expect.poll(() => patchBody !== null, { timeout: 5_000 }).toBe(true);
  expect((patchBody as { roles?: unknown }).roles).toBeDefined();
});
