/**
 * E2E — تعدّد الأدوار: المبدّل + القائمة الجانبية + homeFor
 *
 * ١) معلّم بحلقة → حلقته، والقائمة الجانبية بأقسامه
 * ٢) معلّم بلا حلقة + مدير مُدّكِر → تحويلٌ إلى /admin/muddakir
 * ٣) معلّم بحلقة + مدير مُدّكِر → حلقته، ورابطٌ إلى مُدَّكِر
 * ٤) لا قيمة «•» في أيّ بطاقة ملخّص (فحص الصفر العربيّ)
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

// وضع جلسة وهميّة — نعترض getItem لأيّ مفتاح sb-*-auth-token (مستقلٌّ عن project-ref)
async function setupSession(page: Page, userId = "user-1") {
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return s;
      return orig.call(this, key);
    };
  }, makeSession(userId));
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
}

async function mockApis(page: Page, opts: {
  roles: string[];
  muddakirStaff?: string[];
  teacherCircleCount?: number;
}) {
  const { roles, muddakirStaff = [], teacherCircleCount } = opts;

  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { id: "user-1", name: "عبد الرحيم", roles, muddakirStaff } })
  );

  const isTeacher = roles.includes("TEACHER");
  const hasCircles = teacherCircleCount !== undefined && teacherCircleCount > 0;

  await page.route("**/api/summary", (route) =>
    route.fulfill({
      json: {
        scope: isTeacher ? "teacher" : "student",
        greeting: isTeacher ? "لوحة المعلّم" : "أهلًا",
        nextStep: hasCircles
          ? { title: "حضور اليوم مكتمل", cta: "افتح الجلسة", href: "/admin/session", tone: "bronze" }
          : { title: "لم تُسنَد إليك حلقةٌ بعد", cta: "راجِع الحلقات", href: "/admin/circles", tone: "primary" },
        cards: isTeacher
          ? [
              { key: "circles", label: "حلقاتي", value: teacherCircleCount ? String(teacherCircleCount) : "0", tone: "bronze", href: "/admin/circles" },
              { key: "students", label: "طلاب حلقاتي", value: "0", tone: "primary", href: "/admin/circles" },
              { key: "attendance", label: "حضور اليوم", value: hasCircles ? "1/1" : "0/0", tone: "success", href: "/admin/attendance" },
              { key: "session", label: "جلسات اليوم", value: "0", tone: "bronze", href: "/admin/session" },
            ]
          : [{ key: "me", label: "صفحتي", value: "افتح", tone: "primary", href: "/me" }],
        ...(isTeacher ? { meta: { teacherCircleCount: teacherCircleCount ?? 0 } } : {}),
      },
    })
  );
}

test("1 — معلّم بحلقة → حلقته، والقائمة بأقسامه", async ({ page }) => {
  await setupSession(page);
  await mockApis(page, { roles: ["TEACHER"], teacherCircleCount: 2 });

  await page.goto("/");
  await expect(page).toHaveURL(/\/admin\/unified$/, { timeout: 10_000 });
  await expect(page.locator(".appshell-aside").getByText("التشغيل")).toBeVisible();
  await expect(page.getByTestId("role-switcher")).toHaveCount(0); // دورٌ واحد
});

test("2 — معلّم بلا حلقة + مدير مُدّكِر → تحويل إلى مركز مُدَّكِر", async ({ page }) => {
  await setupSession(page);
  await mockApis(page, { roles: ["TEACHER"], muddakirStaff: ["MANAGER"], teacherCircleCount: 0 });
  await page.route("**/admin/muddakir**", (route) => route.fulfill({ status: 200, body: "<html><body>muddakir page</body></html>" }));

  await page.goto("/");
  await page.waitForURL("**/admin/muddakir/overview", { timeout: 8000 });
});

test("3 — معلّم بحلقة + مدير مُدّكِر → حلقته، ورابطٌ إلى مُدَّكِر يفتحه", async ({ page }) => {
  await setupSession(page);
  await mockApis(page, { roles: ["TEACHER"], muddakirStaff: ["MANAGER"], teacherCircleCount: 1 });

  await page.goto("/");
  await page.route("**/api/muddakir**", (r) => r.fulfill({ json: { today: "2026-12-20", hafiz: [], unassigned: [], supervisors: [], pendingRequests: 0, week: [], lastWeek: null, follow: [], quranDay: { open: false, next: null } } }));
  await expect(page).toHaveURL(/\/admin\/unified$/, { timeout: 10_000 });
  await expect(page.getByTestId("role-switcher")).toHaveCount(0); // المفتاح يغني عنه
  await page.getByTestId("mode-switch").getByRole("link", { name: "مُدَّكِر" }).click();
  await expect(page).toHaveURL(/\/admin\/muddakir\/overview$/, { timeout: 10_000 });
  await expect(page.locator(".appshell-aside").getByText("إدارة مُدَّكِر")).toBeVisible();
});

test("4 — لا قيمة «•» في أيّ بطاقة ملخّص", async ({ page }) => {
  await setupSession(page);
  await mockApis(page, { roles: ["REGISTRAR"] }); // لا صفحة لدوره: يبقى على الملخّص
  await page.route("**/api/summary", (r) => r.fulfill({ json: {
    scope: "student", greeting: "أهلًا بك", nextStep: { title: "—", cta: "تحديث", href: "/", tone: "primary" },
    cards: [{ key: "attendance", label: "حضور اليوم", value: "0/0", tone: "success", href: "/admin/attendance" }],
  } }));

  await page.goto("/");
  // قيمة «٠/٠» تُعرض «لا حلقات بعد» لا نقطةً «•»
  await expect(page.getByText("لا حلقات بعد")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("•")).toHaveCount(0);
  await expect(page).toHaveURL("/");
});
