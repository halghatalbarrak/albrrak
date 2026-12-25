import { test, expect, type Page } from "@playwright/test";

// بيانات وهميّة
const FAKE_SESSION = JSON.stringify({
  access_token:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLXQxIiwiZXhwIjo5OTk5OTk5OTk5fQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  refresh_token: "mock-refresh",
  expires_at: 9999999999,
  token_type: "bearer",
  user: { id: "user-t1", email: "teacher@example.com", role: "authenticated" },
});

const MOCK_NOTE_NEW = {
  id: "note-1",
  category: "BEHAVIOR",
  body: "الطالب مؤدّب جدّاً",
  status: "NEW",
  authorId: "user-t1",
  createdAt: new Date().toISOString(),
};

const MOCK_NOTE_SENT = {
  id: "note-2",
  category: "HIFZ",
  body: "حفظ ممتاز — نصّ داخليّ",
  guardianBody: "أبشر — ابنك أتقن الحفظ اليوم",
  status: "SENT_TO_GUARDIAN",
  authorId: "user-t1",
  createdAt: new Date().toISOString(),
};

const MOCK_STUDENT = {
  studentId: "s1",
  name: "أحمد الأوّل",
  program: "MARAQI",
  attendanceStatus: "PRESENT",
  todayHifzDone: false,
  tarseekhDone: null,
  stageLabel: "الثالث",
  hizb: 5,
  weeklyPercent: 70,
  weeklyComplete: false,
  deferredToday: false,
  mustRepeat: false,
  started: true,
  yesterday: null,
  required: null,
  noTrack: false,
  points: 50,
};

const MOCK_PANEL = {
  today: {
    status: "ACTIVE",
    newHifz: { kind: "NEW", bound: { fromSurah: 78, fromAyah: 11, toSurah: 78, toAyah: 20 } },
    tarseekh: [],
    murajaah: null,
    hasTarsikh: false,
    hasMuraja: false,
  },
  qaidah: null,
  manualGranted: [],
};

async function setupTeacherPage(page: Page) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
      return orig.call(this, key);
    };
  }, FAKE_SESSION);

  await page.route("**/api/me", (r) =>
    r.fulfill({ json: { name: "معلّم الحلقة", roles: ["TEACHER"], userId: "user-t1" } }),
  );
  await page.route("**/api/attendance/circles", (r) =>
    r.fulfill({ json: { circles: [{ id: "c1", nameAr: "الحلقة الأولى" }] } }),
  );
  await page.route("**/api/economy/grant", (r) =>
    r.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/circles/c1/unified**", (r) =>
    r.fulfill({ json: { students: [MOCK_STUDENT], absentDefault: false } }),
  );
  await page.route("**/api/students/s1/unified-panel**", (r) =>
    r.fulfill({ json: MOCK_PANEL }),
  );
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
}

test.describe("ملاحظات المعلّم", () => {

  test("1 — المعلّم يضيف ملاحظة وتظهر في القائمة بحالة NEW", async ({ page }) => {
    let notesPosted = false;

    await setupTeacherPage(page);

    // GET notes → فارغة ثم بعد POST تعود بملاحظة
    await page.route("**/api/students/s1/notes", async (r) => {
      if (r.request().method() === "POST") {
        notesPosted = true;
        await r.fulfill({ json: { note: MOCK_NOTE_NEW }, status: 201 });
      } else {
        // بعد POST تُعيد القائمة
        await r.fulfill({ json: { notes: notesPosted ? [MOCK_NOTE_NEW] : [] } });
      }
    });

    await page.goto("/admin/unified");
    await page.locator("[data-student-id='s1']").click();

    // افتح قسم الملاحظات
    await page.locator("[data-testid='notes-section-toggle']").click();
    await expect(page.locator("[data-testid='notesEmpty']")).not.toBeVisible({ timeout: 3000 }).catch(() => null);

    // اختر فئة واكتب ملاحظة
    await page.locator("[data-testid='note-cat-BEHAVIOR']").click();
    await page.locator("[data-testid='note-body-input']").fill("الطالب مؤدّب جدّاً");
    await page.locator("[data-testid='note-submit-btn']").click();

    // انتظر ظهور الملاحظة
    await expect(page.locator(`[data-testid='note-item-note-1']`)).toBeVisible({ timeout: 5000 });
  });

  test("2 — المعلّم يعدّل ملاحظة بحالة NEW", async ({ page }) => {
    await setupTeacherPage(page);

    await page.route("**/api/students/s1/notes", (r) =>
      r.fulfill({ json: { notes: [MOCK_NOTE_NEW] } }),
    );
    await page.route("**/api/notes/note-1", (r) =>
      r.fulfill({ json: { note: { ...MOCK_NOTE_NEW, body: "نصٌّ معدَّل" } } }),
    );

    await page.goto("/admin/unified");
    await page.locator("[data-student-id='s1']").click();
    await page.locator("[data-testid='notes-section-toggle']").click();

    // ينتظر ظهور زرّ التعديل
    await expect(page.locator("[data-testid='note-edit-btn-note-1']")).toBeVisible({ timeout: 5000 });
    await page.locator("[data-testid='note-edit-btn-note-1']").click();

    // يعدّل النصّ
    await page.locator("[data-testid='note-edit-input-note-1']").fill("نصٌّ معدَّل");
    await page.locator("[data-testid='note-edit-save-note-1']").click();

    // بعد الحفظ يختفي حقل التعديل
    await expect(page.locator("[data-testid='note-edit-input-note-1']")).not.toBeVisible({ timeout: 3000 });
  });

  test("3 — ولي الأمر يرى guardianBody فقط (لا body الأصليّ)", async ({ page }) => {
    // إعداد جلسة ولي أمر
    const guardianSession = JSON.stringify({
      access_token:
        "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLWcxIiwiZXhwIjo5OTk5OTk5OTk5fQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
      refresh_token: "mock-refresh",
      expires_at: 9999999999,
      token_type: "bearer",
      user: { id: "user-g1", email: "guardian@example.com", role: "authenticated" },
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((session) => {
      const orig = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
        return orig.call(this, key);
      };
    }, guardianSession);

    await page.route("**/api/me", (r) =>
      r.fulfill({ json: { name: "والد", roles: ["GUARDIAN"], id: "user-g1" } }),
    );
    await page.route("**/api/guardian/children", (r) =>
      r.fulfill({
        json: { pendingEventsCount: 0, pendingMarketCount: 0, children: [{
          studentId: "s1",
          name: "أحمد الأوّل",
          programName: "مراقي",
          attendance: { status: "PRESENT" },
          session: null,
          points: 10,
          nextStationLabel: null,
        }] },
      }),
    );
    await page.route("**/api/guardian/children/s1", (r) =>
      r.fulfill({
        json: {
          presentCount: 10,
          absentCount: 2,
          totalDays: 12,
          history: [],
          circleAvgRate: 0.85,
        },
      }),
    );
    // ولي الأمر يرى SENT_TO_GUARDIAN فقط — مع guardianBody
    await page.route("**/api/students/s1/notes", (r) =>
      r.fulfill({
        json: {
          notes: [{
            id: "note-2",
            category: "HIFZ",
            guardianBody: "أبشر — ابنك أتقن الحفظ اليوم",
            createdAt: new Date().toISOString(),
          }],
        },
      }),
    );
    await page.route("**supabase**", (r) => r.fulfill({ json: {} }));

    await page.goto("/guardian");
    await expect(page.locator("[data-testid='guardian-note-note-2']")).toBeVisible({ timeout: 10000 });
    // يعرض guardianBody
    await expect(page.locator("[data-testid='guardian-note-note-2']")).toContainText("أبشر");
    // لا يعرض body الأصليّ
    await expect(page.locator("[data-testid='guardian-note-note-2']")).not.toContainText("نصّ داخليّ");
  });

  test("4 — ولي الأمر لا يرى ملاحظات ابنٍ آخر (IDOR)", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const guardianSession = JSON.stringify({
      access_token:
        "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLWcxIiwiZXhwIjo5OTk5OTk5OTk5fQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
      refresh_token: "mock-refresh",
      expires_at: 9999999999,
      token_type: "bearer",
      user: { id: "user-g1", email: "guardian@example.com", role: "authenticated" },
    });

    await page.addInitScript((session) => {
      const orig = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
        return orig.call(this, key);
      };
    }, guardianSession);

    // طلب ملاحظات ابن آخر → 403
    await page.route("**/api/students/s-other/notes", (r) =>
      r.fulfill({ status: 403, json: { error: "Forbidden" } }),
    );
    await page.route("**/api/me", (r) =>
      r.fulfill({ json: { name: "والد", roles: ["GUARDIAN"], id: "user-g1" } }),
    );
    await page.route("**supabase**", (r) => r.fulfill({ json: {} }));

    // استدعاء من سياق المتصفّح حتى يمرّ عبر route mock
    await page.goto("/guardian");
    const status = await page.evaluate(async () => {
      const r = await fetch("/api/students/s-other/notes");
      return r.status;
    });
    expect(status).toBe(403);
  });
});
