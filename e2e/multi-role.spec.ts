/**
 * E2E — تعدّد الأدوار: المبدّل + القائمة الجانبية + homeFor
 *
 * ١) معلّم بحلقة → اللوحة الرئيسية (لا تحويل)، القائمة الجانبية بأقسام الحلقات
 * ٢) معلّم بلا حلقة + مدير مُدّكِر → تحويلٌ إلى /admin/muddakir
 * ٣) معلّم بحلقة + مدير مُدّكِر → اللوحة الرئيسية، مبدّلٌ بزرّين في الشريط العلوي
 * ٤) مبدّل «مُدّكِر» → يُبرز قسم مُدّكِر في الشريط الجانبيّ
 * ٥) لا قيمة «•» في أيّ بطاقة ملخّص (فحص الصفر العربيّ)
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

function mockApis(page: Parameters<Parameters<typeof test>[1]>[0]["page"], opts: {
  roles: string[];
  muddakirStaff?: string[];
  teacherCircleCount?: number;
}) {
  const { roles, muddakirStaff = [], teacherCircleCount } = opts;

  page.route("**/api/me", (route) =>
    route.fulfill({ json: { id: "user-1", name: "عبد الرحيم", roles, muddakirStaff } })
  );

  const isTeacher = roles.includes("TEACHER");
  const hasCircles = teacherCircleCount !== undefined && teacherCircleCount > 0;

  page.route("**/api/summary", (route) =>
    route.fulfill({
      json: {
        scope: isTeacher ? "teacher" : "student",
        greeting: isTeacher ? "لوحة المعلّم" : "أهلًا",
        nextStep: hasCircles
          ? { title: "حضور اليوم مكتمل", cta: "افتح الجلسة", href: "/admin/session", tone: "bronze" }
          : { title: "لم تُسنَد إليك حلقةٌ بعد", cta: "راجِع الحلقات", href: "/admin/circles", tone: "primary" },
        cards: isTeacher
          ? [
              { key: "circles", label: "حلقاتي", value: teacherCircleCount ? String(teacherCircleCount) : "٠", tone: "bronze", href: "/admin/circles" },
              { key: "students", label: "طلاب حلقاتي", value: "٠", tone: "primary", href: "/admin/circles" },
              { key: "attendance", label: "حضور اليوم", value: hasCircles ? "١/١" : "٠/٠", tone: "success", href: "/admin/attendance" },
              { key: "session", label: "جلسات اليوم", value: "٠", tone: "bronze", href: "/admin/session" },
            ]
          : [{ key: "me", label: "صفحتي", value: "افتح", tone: "primary", href: "/me" }],
        ...(isTeacher ? { meta: { teacherCircleCount: teacherCircleCount ?? 0 } } : {}),
      },
    })
  );
}

test("١ — معلّم بحلقة → اللوحة الرئيسية، لا تحويل", async ({ page }) => {
  await page.context().addInitScript((s) => {
    localStorage.setItem("sb-localhost-auth-token", s);
  }, makeSession("user-1"));

  mockApis(page, { roles: ["TEACHER"], teacherCircleCount: 2 });

  await page.goto("/");
  await page.waitForLoadState("networkidle");

  await expect(page).not.toHaveURL(/\/admin\/muddakir/);
  await expect(page).toHaveURL("/");

  const sidebar = page.locator(".appshell-aside");
  await expect(sidebar).toBeVisible();
  await expect(sidebar.getByText("الحلقات والحضور")).toBeVisible();
});

test("٢ — معلّم بلا حلقة + مدير مُدّكِر → تحويل إلى مركز المدّكر", async ({ page }) => {
  await page.context().addInitScript((s) => {
    localStorage.setItem("sb-localhost-auth-token", s);
  }, makeSession("user-1"));

  mockApis(page, { roles: ["TEACHER"], muddakirStaff: ["MANAGER"], teacherCircleCount: 0 });
  page.route("**/admin/muddakir**", (route) => route.fulfill({ status: 200, body: "<html><body>muddakir page</body></html>" }));

  await page.goto("/");
  await page.waitForURL("**/admin/muddakir", { timeout: 5000 });
  expect(page.url()).toContain("/admin/muddakir");
});

test("٣ — معلّم بحلقة + مدير مُدّكِر → مبدّلُ أدوارٍ بزرّين", async ({ page }) => {
  await page.context().addInitScript((s) => {
    localStorage.setItem("sb-localhost-auth-token", s);
  }, makeSession("user-1"));

  mockApis(page, { roles: ["TEACHER"], muddakirStaff: ["MANAGER"], teacherCircleCount: 1 });

  await page.goto("/");
  await page.waitForLoadState("networkidle");

  await expect(page).toHaveURL("/");
  const switcher = page.getByTestId("role-switcher");
  await expect(switcher).toBeVisible();
  await expect(switcher.getByText("الحلقات")).toBeVisible();
  await expect(switcher.getByText("مُدَّكِر")).toBeVisible();
});

test("٤ — مبدّل «مُدّكِر» يُظهر قسمه في الشريط الجانبيّ", async ({ page }) => {
  await page.context().addInitScript((s) => {
    localStorage.setItem("sb-localhost-auth-token", s);
  }, makeSession("user-1"));

  mockApis(page, { roles: ["TEACHER"], muddakirStaff: ["MANAGER"], teacherCircleCount: 1 });

  await page.goto("/");
  await page.waitForLoadState("networkidle");

  await page.getByTestId("role-switcher").getByText("مُدَّكِر").click();

  const sidebar = page.locator(".appshell-aside");
  await expect(sidebar.getByText("مركز مُدَّكِر")).toBeVisible();
});

test("٥ — لا قيمة «•» في أيّ بطاقة ملخّص (معلّم بلا حلقة)", async ({ page }) => {
  await page.context().addInitScript((s) => {
    localStorage.setItem("sb-localhost-auth-token", s);
  }, makeSession("user-1"));

  mockApis(page, { roles: ["TEACHER"], teacherCircleCount: 0 });

  await page.goto("/");
  await page.waitForLoadState("networkidle");

  // قيمة «٠/٠» يجب أن تُعرض «لا حلقات بعد» لا نقطةً «•»
  await expect(page.getByText("•")).toHaveCount(0);
  // «لا حلقات بعد» يجب أن تظهر بدلًا من «٠/٠»
  await expect(page.getByText("لا حلقات بعد")).toBeVisible();
});
