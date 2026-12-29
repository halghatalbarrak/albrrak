/** الفترة التجريبية في مُدَّكِر: صفحة المستجدّ، ورفيقه، وتنبيه المشرف، وصفحة الإدارة. بيانات وهميّة. */
import { test, expect, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});
const NAME = "حافظ تجريبي 1", FRIEND = "حافظ تجريبي 2";
const TRIAL = {
  day: 6, days: 28, endsOn: "2099-01-28", welcomeHeard: false, road: { stage: 1, memorized: 4, total: 104, near: { faces: 10, left: 6, days: 6 } },
  week: 5, question: 47000 as number | null, companion: { chat: "c1", name: FRIEND, fresh: 1 },
};
const MINE = { trial: TRIAL as typeof TRIAL | null, welcomeId: "w1" as string | null, letter: { text: null as string | null, show: false }, certificateId: null as string | null, companionOf: [] as object[] };
const TODAY = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Riyadh" }).slice(0, 10);
const VIEW = {
  dayDate: TODAY, track: 1, reviewOnly: false, status: "ACTIVE", phase: "MEMORIZE", ward: null, stageProgress: null,
  stage: { number: 1, startJuz: 1, endJuz: 5, faceInStage: 5, stageTotal: 104, currentPage: 5 }, meeting: { day: "WEDNESDAY", facesToRead: 4 },
  plan: { dayDate: TODAY, reviewOnly: false, excused: false, yesterday: [], newFaces: [5], ribat: [2, 3, 4], reviewSlice: [1], newRange: { fromSurah: 2, fromAyah: 25, toSurah: 2, toAyah: 29 }, linkingAyah: null, yesterdayLinkingAyah: null, openTreatments: [], makeup: null },
  settings: { newReps: 5, firstCleanReps: 3, yesterdayReps: 2, treatmentLineReps: 2 }, trackChange: { tracks: [1, 2, 3], pendingTrack: null, effectiveFrom: null, requestedTrack: null },
  gami: { streakCurrent: 5, streakLongest: 5, badgeCount: 0, latestBadge: null },
};

async function open(page: Page, url: string, me: object, locale = "ar") {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: NAME, userId: "u1", roles: ["STUDENT"], muddakirStaff: [], isMuddakirHafiz: true, ...me } }));
  await page.goto(url);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }) : null);
async function hafiz(page: Page, state: typeof MINE, posts: Record<string, unknown>[] = []) {
  await page.route("**/api/muddakir/today**", (r) => r.fulfill({ json: VIEW }));
  await page.route("**/api/muddakir/trial**", (r) => {
    if (r.request().method() === "POST") {
      const b = r.request().postDataJSON() as Record<string, unknown>;
      posts.push(b);
      if (b.action === "letter") state.letter = { text: b.text as string, show: false };
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({ json: state });
  });
  await page.route("**/api/muddakir/trial/welcome/**", (r) => r.fulfill({ status: 200, contentType: "audio/mpeg", body: "ID3" }));
  const lines = [{ id: "m1", at: "2099-01-05T10:00:00Z", mine: false, body: "أهلاً بك" }];
  await page.route("**/api/muddakir/trial/chat**", (r) => {
    if (r.request().method() === "POST") { lines.push({ id: "m2", at: "2099-01-05T11:00:00Z", mine: true, body: (r.request().postDataJSON() as { text: string }).text }); return r.fulfill({ json: { ok: true } }); }
    return r.fulfill({ json: { name: FRIEND, lines } });
  });
}

for (const [locale, heavy, save] of [["ar", "ثقيل", "حفظ"], ["en", "Heavy", "Save"], ["ru", "Тяжело", "Сохранить"]] as const) {
  test(`المستجدّ (${locale}): الترحيب والخريطة والسؤال ورسالته ورفيقه`, async ({ page }) => {
    const posts: Record<string, unknown>[] = [];
    await hafiz(page, structuredClone(MINE), posts);
    await open(page, "/muddakir", {}, locale);
    await expect(page.getByTestId("trial-welcome").locator("audio")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("trial-road")).toContainText("10");
    expect(await overflow(page)).toBe(0);
    await shot(page, `mine-${locale}`);
    await page.getByTestId("trial-question").getByRole("button", { name: heavy, exact: true }).click();
    await expect(page.getByTestId("trial-question").getByRole("status")).toBeVisible();
    const letter = page.getByTestId("trial-letter");
    await letter.locator("textarea").fill("لأحفظ كتاب الله");
    await letter.getByRole("button", { name: save, exact: true }).click();
    await letter.locator("summary").click();
    await expect(letter).toContainText("لأحفظ كتاب الله");
    const friend = page.getByTestId("trial-companion");
    await friend.getByRole("button").first().click();
    await expect(friend.locator("[data-line]")).toHaveCount(1);
    await friend.locator("textarea").fill("السلام عليكم");
    await friend.locator("button[type=submit]").click();
    await expect(friend.locator("[data-line]")).toHaveCount(2);
    expect(posts).toEqual([{ action: "answer", answer: "HEAVY" }, { action: "letter", text: "لأحفظ كتاب الله" }]);
    expect(await overflow(page)).toBe(0);
    await shot(page, `chat-${locale}`);
  });
}

test("انقطع ثلاثة أيّام: رسالته أوّلاً، وسماع الشيخ يُعاد", async ({ page }) => {
  await hafiz(page, { ...structuredClone(MINE), letter: { text: "لأحفظ كتاب الله", show: true }, trial: { ...TRIAL, welcomeHeard: true, question: null } });
  await open(page, "/muddakir", {});
  await expect(page.getByTestId("trial").locator("section").first()).toContainText("لأحفظ كتاب الله", { timeout: 10_000 });
  await page.getByTestId("trial-welcome").locator("summary").click();
  await expect(page.getByTestId("trial-welcome").locator("audio")).toBeVisible();
  await expect(page.getByTestId("trial-question")).toHaveCount(0);
});

test("بعد الفترة: الشهادة. والرفيق يرى الاسم والتذكير وحدهما", async ({ page }) => {
  await hafiz(page, { ...structuredClone(MINE), trial: null, welcomeId: null, certificateId: "k1", companionOf: [{ chat: "c1", name: FRIEND, fresh: 0, remind: true }] });
  await page.route("**/api/certificates/k1/image?url=1", (r) => r.fulfill({ json: { url: "/icons/none.png" } }));
  await open(page, "/muddakir", {});
  const friend = page.getByTestId("trial-friend");
  await expect(friend).toContainText(FRIEND, { timeout: 10_000 });
  await expect(friend.getByRole("status")).toBeVisible();
  await expect(page.getByTestId("trial-road")).toHaveCount(0);
  await page.getByTestId("trial-start").locator("summary").click();
  await page.getByRole("button", { name: "عرض الشهادة" }).click();
  await expect(page.getByTestId("trial-start").locator("img")).toHaveCount(1);
  await shot(page, "after");
});

test("المشرف: تنبيه الثقيل يزول بـ«علمت»", async ({ page }) => {
  const posts: unknown[] = [];
  await page.route("**/api/muddakir/trial**", (r) => { if (r.request().method() === "POST") posts.push(r.request().postDataJSON()); return r.fulfill({ json: { alerts: [{ id: "a1", name: NAME, on: "2099-01-05" }] } }); });
  await page.route("**/api/muddakir/supervisor**", (r) => r.fulfill({ json: { canManageAll: false, meetingOn: "2099-01-06", hafiz: [] } }));
  await open(page, "/muddakir/supervisor", { roles: [], muddakirStaff: ["SUPERVISOR"], isMuddakirHafiz: false });
  const alert = page.getByTestId("trial-alert");
  await expect(alert).toContainText(NAME, { timeout: 10_000 });
  await alert.getByRole("button", { name: "علمت" }).click();
  await expect(alert).toHaveCount(0);
  expect(posts).toEqual([{ action: "seen", id: "a1" }]);
});

for (const locale of ["ar", "en", "ru"]) {
  test(`الإدارة (${locale}): رفع الصوت، واختيار الرفيق، وإنهاءٌ بتأكيد`, async ({ page }) => {
    const calls: unknown[] = [];
    const data = {
      days: 28, limits: { min: 14, max: 90 }, welcome: null as object | null, companions: [{ id: "h2", name: FRIEND }, { id: "h3", name: "حافظة تجريبية" }], others: [{ id: "h4", name: "حافظ تجريبي 4" }],
      rows: [{ studentId: "h1", name: NAME, supervisor: null, startsOn: "2099-01-01", endsOn: "2099-01-28", state: "live", companion: null as object | null, options: ["h2"], answers: [{ id: "a1", answer: "HEAVY", on: "2099-01-05", seen: false }] }],
    };
    await page.route("**/api/muddakir/trial/welcome/**", (r) => r.fulfill({ status: 200, contentType: "audio/mpeg", body: "ID3" }));
    await page.route("**/api/muddakir/trial/manage", (r) => {
      const m = r.request().method();
      if (m === "PUT") { calls.push("PUT"); data.welcome = { id: "w1", at: "2099-01-01T00:00:00Z" }; }
      if (m === "POST") { const b = r.request().postDataJSON(); calls.push(b); if (b.action === "companion") data.rows[0]!.companion = { id: "h2", name: FRIEND }; }
      return r.fulfill({ json: m === "GET" ? data : { ok: true } });
    });
    await open(page, "/admin/muddakir/trial", { roles: ["CIRCLE_MANAGER"], isMuddakirHafiz: false }, locale);
    const audio = page.getByTestId("trial-audio"), row = page.getByTestId("trial-row");
    await expect(row).toBeVisible({ timeout: 10_000 });
    await audio.locator("input[type=file]").setInputFiles({ name: "a.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("ID3") });
    await expect(audio.locator("audio")).toBeVisible();
    await expect(row.locator("option")).toHaveCount(2); // من جنسه وحدهم
    await row.locator("select").selectOption("h2");
    await expect(row.locator("select")).toHaveValue("h2");
    await expect(page.getByRole("status")).toBeVisible();
    expect(await overflow(page)).toBe(0);
    await shot(page, `admin-${locale}`);
    const end = row.locator("button").last();
    await end.click();
    await end.click();
    await expect.poll(() => calls).toEqual(["PUT", { action: "companion", studentId: "h1", companionId: "h2" }, { action: "end", studentId: "h1" }]);
  });
}
