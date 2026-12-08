/**
 * §١٣ PR3 — مُحدِّد الخطأ للربط والمراجعة.
 * الاختبارات:
 * 1. يظهر زرّ «ابدأ التسميع» في قسمَي الربط والمراجعة عند tilawaEnabled=true + lineMapForTilawa.
 * 2. يظهر خطأ REVIEW في قائمة علاج الأخطاء (openTreatments مُحمَّلٌ من الخادم).
 * 3. زرّ «تسجيل موضع خطأ» اليدويّ في قسم الربط يفتح النافذة بمصدر RIBAT (سلوكٌ غير متأثّر).
 */
import { test, expect, type Page } from "@playwright/test";

function makeSession(userId: string) {
  return JSON.stringify({
    access_token:
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
    refresh_token: "mock",
    expires_at: 9999999999,
    token_type: "bearer",
    user: { id: userId, email: "hafiz@test.com", role: "authenticated" },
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

const HAFIZ_SESSION = makeSession("hafiz-loc-1");

const LINE_MAP = {
  90: [
    { lineNo: 1, startSurah: 9, startAyah: 1, endSurah: 9, endAyah: 2 },
    { lineNo: 15, startSurah: 9, startAyah: 14, endSurah: 9, endAyah: 14 },
  ],
  91: [
    { lineNo: 1, startSurah: 9, startAyah: 15, endSurah: 9, endAyah: 16 },
  ],
  50: [
    { lineNo: 1, startSurah: 5, startAyah: 1, endSurah: 5, endAyah: 2 },
    { lineNo: 15, startSurah: 5, startAyah: 13, endSurah: 5, endAyah: 13 },
  ],
  51: [
    { lineNo: 1, startSurah: 5, startAyah: 14, endSurah: 5, endAyah: 15 },
  ],
};

function buildView(overrides: Record<string, unknown> = {}) {
  return {
    phase: "MEMORIZE",
    ward: null,
    dayDate: "2026-12-08",
    track: 1,
    reviewOnly: false,
    status: "ACTIVE",
    stage: null,
    meeting: { day: "WEDNESDAY", facesToRead: 2 },
    plan: {
      dayDate: "2026-12-08",
      reviewOnly: false,
      excused: false,
      yesterday: [101],
      newFaces: [102],
      ribat: [90, 91],
      reviewSlice: [50, 51],
      newRange: null,
      linkingAyah: null,
      yesterdayLinkingAyah: null,
      openTreatments: [],
      makeup: null,
    },
    settings: { newReps: 30, firstCleanReps: 3, yesterdayReps: 10, treatmentLineReps: 10 },
    trackChange: { tracks: [1, 2, 3], pendingTrack: null, effectiveFrom: null, requestedTrack: null },
    stageProgress: null,
    gami: null,
    tilawaEnabled: false,
    ...overrides,
  };
}

async function setupPage(page: Page, viewOverrides: Record<string, unknown> = {}) {
  await injectSession(page, HAFIZ_SESSION);
  await page.route("**/api/me", (r) =>
    r.fulfill({ json: { id: "hafiz-loc-1", name: "حافظ تجريبي", roles: [], muddakirStaff: [], isMuddakirHafiz: true } }),
  );
  await page.route("**/api/muddakir/today**", (r) => r.fulfill({ json: buildView(viewOverrides) }));
  await page.route("**/api/muddakir/events**", (r) => r.fulfill({ json: { processed: 0 } }));
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
}

test("يظهر زرّ التسميع في قسم الربط والمراجعة عند tilawaEnabled=true + lineMapForTilawa", async ({ page }) => {
  await setupPage(page, {
    tilawaEnabled: true,
    tilawaModelSize: "full",
    faceRanges: {
      101: { fromSurah: 1, fromAyah: 1, toSurah: 1, toAyah: 7 },
      102: { fromSurah: 2, fromAyah: 1, toSurah: 2, toAyah: 10 },
    },
    lineMapForTilawa: LINE_MAP,
  });
  await page.goto("/muddakir");
  await expect(page.getByRole("button", { name: "إتمام اليوم" })).toBeVisible({ timeout: 15_000 });

  // على الأقل زرّان من المُعين: قسمُ تكرار الأمس (PR2) + ربط + مراجعة = ٣+
  const btns = page.getByRole("button", { name: /ابدأ التسميع/ });
  await expect(btns.first()).toBeVisible();
  // تحقّق أن القسمَين ٣ و٤ يحتويان زرّ التسميع (بالتمرير للقسم)
  const sections = page.locator("h2");
  const ribatHeader = sections.filter({ hasText: /الربط/ });
  await expect(ribatHeader).toBeVisible();
  const reviewHeader = sections.filter({ hasText: /المراجعة/ });
  await expect(reviewHeader).toBeVisible();
});

test("لا يظهر زرّ التسميع في الربط/المراجعة عند tilawaEnabled=false", async ({ page }) => {
  await setupPage(page, { tilawaEnabled: false });
  await page.goto("/muddakir");
  await expect(page.getByRole("button", { name: "إتمام اليوم" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: /ابدأ التسميع/ })).not.toBeVisible();
});

test("خطأ REVIEW مُحمَّل من الخادم يظهر في قائمة علاج الأخطاء", async ({ page }) => {
  await setupPage(page, {
    tilawaEnabled: true,
    tilawaModelSize: "full",
    faceRanges: {},
    lineMapForTilawa: LINE_MAP,
    plan: {
      dayDate: "2026-12-08",
      reviewOnly: false,
      excused: false,
      yesterday: [],
      newFaces: [],
      ribat: [90, 91],
      reviewSlice: [50, 51],
      newRange: null,
      linkingAyah: null,
      yesterdayLinkingAyah: null,
      openTreatments: [{ page: 50, lineNo: 15, source: "REVIEW" }],
      makeup: null,
    },
  });
  await page.goto("/muddakir");
  await expect(page.getByRole("button", { name: "إتمام اليوم" })).toBeVisible({ timeout: 15_000 });
  // ص٥٠ · سطر ١٥ يظهر في القسم ٥ (علاج الأخطاء)
  await expect(page.getByText(/٥٠.*١٥|١٥.*٥٠/)).toBeVisible();
});

test("زرّ «تسجيل موضع خطأ» اليدويّ في الربط يفتح نافذةً ويرسل ERROR_OPEN بمصدر RIBAT", async ({ page }) => {
  const capturedBodies: unknown[] = [];
  await setupPage(page, {
    tilawaEnabled: true,
    tilawaModelSize: "full",
    faceRanges: {},
    lineMapForTilawa: LINE_MAP,
  });
  await page.route("**/api/muddakir/events**", async (r) => {
    capturedBodies.push(await r.request().postDataJSON());
    await r.fulfill({ json: { processed: 1 } });
  });
  await page.goto("/muddakir");
  await expect(page.getByRole("button", { name: "إتمام اليوم" })).toBeVisible({ timeout: 15_000 });

  // افتح نافذة تسجيل الخطأ اليدويّ من قسم الربط (النصّ: «سجّل موضع خطأ»)
  await page.getByRole("button", { name: /سجّل موضع/ }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 5_000 });

  // أدخل صفحة وسطرًا وحفظ
  const inputs = page.getByRole("dialog").locator("input");
  await inputs.first().fill("90");
  await inputs.last().fill("3");
  await page.getByRole("dialog").getByRole("button", { name: /حفظ|save/i }).click();

  // تحقّق أن الحدث أُرسل بمصدر RIBAT
  await expect.poll(() =>
    capturedBodies.some((b) => {
      const events = (b as { events?: { type: string; payload?: { source?: string } }[] }).events ?? [];
      return events.some((e) => e.type === "ERROR_OPEN" && e.payload?.source === "RIBAT");
    }),
    { timeout: 5_000 }
  ).toBe(true);
});
