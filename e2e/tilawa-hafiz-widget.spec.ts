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

const BASE_VIEW = {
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
};

async function setupMuddakirPage(page: Page, viewOverrides: Record<string, unknown> = {}) {
  await page.context().addInitScript((session: string) => {
    const key = `sb-${location.hostname.replace(/\./g, "-")}-auth-token`;
    localStorage.setItem(key, session);
  }, makeSession("hafiz-1"));

  await page.route("**/api/muddakir/today", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...BASE_VIEW, ...viewOverrides }) });
  });

  await page.route("**/api/me", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "hafiz-1", name: "حافظ تجريبي", roles: [], muddakirStaff: [], isMuddakirHafiz: true }) });
  });
}

test("لا يظهر زرّ التسميع عند tilawaEnabled=false (الافتراضيّ)", async ({ page }) => {
  await setupMuddakirPage(page, { tilawaEnabled: false });
  await page.goto("/muddakir");
  await page.waitForSelector("text=تكرار الأمس", { timeout: 8000 });
  await expect(page.getByRole("button", { name: /ابدأ التسميع/ })).not.toBeVisible();
});

test("يظهر زرّ التسميع عند tilawaEnabled=true", async ({ page }) => {
  await setupMuddakirPage(page, {
    tilawaEnabled: true,
    tilawaModelSize: "full",
    faceRanges: {
      101: { fromSurah: 1, fromAyah: 1, toSurah: 1, toAyah: 7 },
      102: { fromSurah: 2, fromAyah: 1, toSurah: 2, toAyah: 10 },
    },
  });
  await page.goto("/muddakir");
  await page.waitForSelector("text=تكرار الأمس", { timeout: 8000 });
  const btns = page.getByRole("button", { name: /ابدأ التسميع/ });
  await expect(btns.first()).toBeVisible();
});
