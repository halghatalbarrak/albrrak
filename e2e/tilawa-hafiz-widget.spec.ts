/**
 * §١٣ — ودجة مُعين التسميع في شاشة الحافظ اليوميّة (PR2).
 * تتحقّق من أن زرّ «ابدأ التسميع» يظهر عند tilawaEnabled=true
 * ولا يظهر عند tilawaEnabled=false (العرض الافتراضيّ).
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

const HAFIZ_SESSION = makeSession("hafiz-1");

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
      ribat: [90, 91, 92],
      reviewSlice: [50, 51],
      newRange: { fromSurah: 2, fromAyah: 1, toSurah: 2, toAyah: 10 },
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
    r.fulfill({ json: { id: "hafiz-1", name: "حافظ تجريبي", roles: [], muddakirStaff: [], isMuddakirHafiz: true } }),
  );
  await page.route("**/api/muddakir/today**", (r) => r.fulfill({ json: buildView(viewOverrides) }));
  await page.route("**/api/muddakir/events**", (r) => r.fulfill({ json: { processed: 0 } }));
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
}

test("لا يظهر زرّ التسميع عند tilawaEnabled=false (الافتراضيّ)", async ({ page }) => {
  await setupPage(page, { tilawaEnabled: false });
  await page.goto("/muddakir");
  await expect(page.getByRole("button", { name: "إتمام اليوم" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: /ابدأ التسميع/ })).not.toBeVisible();
});

test("يظهر زرّ التسميع عند tilawaEnabled=true", async ({ page }) => {
  await setupPage(page, {
    tilawaEnabled: true,
    tilawaModelSize: "full",
    faceRanges: {
      101: { fromSurah: 1, fromAyah: 1, toSurah: 1, toAyah: 7 },
      102: { fromSurah: 2, fromAyah: 1, toSurah: 2, toAyah: 10 },
    },
  });
  await page.goto("/muddakir");
  await expect(page.getByRole("button", { name: "إتمام اليوم" })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: /ابدأ التكرار/ }).first().click(); // المُعين في شاشة التكرار
  const btns = page.getByRole("button", { name: /ابدأ التسميع/ });
  await expect(btns.first()).toBeVisible();
});
