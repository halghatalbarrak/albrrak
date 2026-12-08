/**
 * ج-١٨ — تسكين مراقي يتزامن مع الشاشة الموحّدة.
 * يتحقّق أن صفحة التسكين:
 *  ١. لا تُحوِّل فور الحفظ (بل تعرض رسالة وتعيد تحميل البيانات).
 *  ٢. تعرض معاينة الخطّة بعد التسكين (data-testid="today-preview").
 */
import { test, expect, type Page } from "@playwright/test";

function makeSession(userId: string) {
  return JSON.stringify({
    access_token:
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
    refresh_token: "mock",
    expires_at: 9999999999,
    token_type: "bearer",
    user: { id: userId, email: "admin@test.com", role: "authenticated" },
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
}

test("تسكين مراقي: يبقى في الصفحة ويعرض معاينة الخطّة", async ({ page }) => {
  const STUDENT_ID = "placement-test-student-1";
  await injectSession(page, makeSession("admin-user-placement-1"));

  await page.route("**/api/me", (r) =>
    r.fulfill({
      json: {
        id: "admin-user-placement-1",
        name: "مدير التسكين",
        roles: ["SUPER_ADMIN"],
        muddakirStaff: [],
        isMuddakirHafiz: false,
      },
    }),
  );

  await page.route(`**/api/students/${STUDENT_ID}/placement`, async (r) => {
    if (r.request().method() === "GET") {
      await r.fulfill({
        json: {
          studentName: "طالب الاختبار",
          programKey: "MARAQI",
          pending: null,
          programs: [{ id: "prog-maraqi-1", key: "MARAQI", nameAr: "مراقي" }],
          qaidah: null,
          maraqi: { reachedSurah: null, reachedAyah: null, outOfOrder: [], track: null },
          history: [],
        },
      });
    } else if (r.request().method() === "POST") {
      await r.fulfill({ json: { ok: true } });
    } else {
      await r.continue();
    }
  });

  // بعد التسكين تُستدعى today-target
  await page.route(`**/api/students/${STUDENT_ID}/today-target`, (r) =>
    r.fulfill({
      json: {
        status: "ACTIVE",
        newHifz: {
          kind: "NEW",
          bound: { fromSurah: 84, fromAyah: 1, toSurah: 84, toAyah: 25 },
        },
        tarseekh: [{ fromSurah: 97, fromAyah: 1, toSurah: 97, toAyah: 5 }],
        hasTarsikh: true,
        murajaah: { dayNo: 1, totalStock: 2, todaySlice: [{ fromSurah: 1, fromAyah: 1, toSurah: 1, toAyah: 7 }] },
        hasMuraja: true,
      },
    }),
  );

  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));

  await page.goto(`/admin/students/${STUDENT_ID}/placement`);
  await expect(page.getByRole("heading", { name: /تسكين مراقي/ })).toBeVisible({ timeout: 15_000 });

  // انقر «حفظ التسكين»
  await page.getByRole("button", { name: /حفظ التسكين/ }).click();

  // يبقى في الصفحة (لا يُحوَّل لـ /admin/students)
  await expect(page).toHaveURL(new RegExp(`/admin/students/${STUDENT_ID}/placement`), { timeout: 5_000 });

  // رسالة «سُكِّن على مراقي.»
  await expect(page.getByText("سُكِّن على مراقي.")).toBeVisible({ timeout: 5_000 });

  // معاينة الخطّة ظاهرة
  await expect(page.getByTestId("today-preview")).toBeVisible({ timeout: 5_000 });
});
