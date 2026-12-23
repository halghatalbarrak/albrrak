/** E2E — الحصاد (§١٤): الأوضاع الثلاثة، والعجلة تقف على اختيار الخادم، والجلسة، والقرار الإلزاميّ. */
import { test, expect, type Page } from "@playwright/test";

const FAKE_SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.mock",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer",
  user: { id: "user-1", email: "a@example.com", role: "authenticated" },
});
const now = new Date().toISOString();
const SETTINGS = { event: "HIZB", drawFaces: 5, weights: { WORD: 1, LETTER: 0.5, FORGOTTEN_AYAH: 2, HESITATION: 0.25 }, max: [1, 3, 5] };
const OVERVIEW = {
  settings: SETTINGS, isManager: true, circles: [{ id: "c1", name: "حلقة النور" }, { id: "c2", name: "حلقة الفجر" }],
  auto: [
    { studentId: "s1", name: "طالب أول", circle: "حلقة النور", stageId: "h59", stageLabel: "الحزب ٥٩", readyAt: now, canStart: true },
    { studentId: "s2", name: "طالب ثانٍ", circle: "حلقة الفجر", stageId: "h60", stageLabel: "الحزب ٦٠", readyAt: now, canStart: false },
  ],
  stage: [
    { studentId: "s3", name: "طالب ثالث", circle: "حلقة النور", mainStageId: "m1", label: "المرحلة الأولى", state: "READY", endsOn: null, canStart: true, canDefer: false },
    { studentId: "s4", name: "طالب رابع", circle: "حلقة النور", mainStageId: "m1", label: "المرحلة الأولى", state: "LEAVE", endsOn: "2026-12-30", canStart: false, canDefer: true },
  ],
  recent: [{ id: "r1", name: "طالب خامس", circle: "حلقة النور", label: "الحزب ٥٨", at: now, rank: "PASS", decision: "RESTART" }],
};
const NAMES = ["أحمد", "بدر", "تميم", "ثامر", "جابر", "حسن", "خالد"].map((name, i) => ({ id: `d${i}`, name: `${name} التجريبي`, drawn: i === 6 }));

async function setup(page: Page, path = "/admin/hasad", overview: object = OVERVIEW) {
  const sent: { url: string; method: string; body: unknown }[] = [];
  let won = false;
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key);
    };
  }, FAKE_SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/mushaf-asset/**", (r) => (r.request().url().endsWith(".json")
    ? r.fulfill({ json: [{ surahNumber: 78, ayahNumber: 2, polygon: "M10 10 H300 V40 H10 Z" }] })
    : r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="345" height="550"><rect width="345" height="550" fill="#fffdf6"/></svg>' })));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "المدير", roles: ["SUPER_ADMIN"] } }));
  await page.route("**/api/mushaf/faces/*", (r) => {
    const n = Number(r.request().url().split("/").pop());
    return r.fulfill({ json: { page: n, fromSurah: 78, fromAyah: 1, toSurah: 78, toAyah: 5, ayahs: [1, 2, 3, 4, 5].map((ayah) => ({ surah: 78, ayah })), imageUrl: "/mushaf-asset/p.svg", polygonsUrl: "/mushaf-asset/p.json", polygonViewBox: { width: 345, height: 550 } } });
  });
  await page.route("**/api/hasad/overview", (r) => r.fulfill({ json: overview }));
  await page.route("**/api/hasad/faces/*", (r) => r.fulfill({ json: { pages: [582, 583, 584] } }));
  await page.route("**/api/stage-exams/faces?*", (r) => r.fulfill({ json: { hizbs: [{ stageId: "h60", label: "الحزب ٦٠", pages: [591] }, { stageId: "h59", label: "الحزب ٥٩", pages: [582, 583] }] } }));
  await page.route("**/api/hasad/draw**", (r) => {
    const q = r.request();
    if (q.method() === "GET") {
      return r.fulfill({ json: {
        cycle: 3, students: NAMES.map((x) => (won && x.id === "d2" ? { ...x, drawn: true } : x)),
        current: won ? { lotId: "lot1", studentId: "d2", name: "تميم التجريبي", canStart: true, result: null } : null,
      } });
    }
    sent.push({ url: new URL(q.url()).pathname, method: q.method(), body: q.postDataJSON() });
    won = q.method() === "POST";
    return r.fulfill({ json: { lotId: "lot1", studentId: "d2" } });
  });
  for (const u of ["**/api/students/*/hasad", "**/api/students/*/stage-exam", "**/api/hasad/settings", "**/api/stage-exams/defer"]) {
    await page.route(u, (r) => {
      sent.push({ url: new URL(r.request().url()).pathname, method: r.request().method(), body: r.request().postDataJSON() });
      return r.fulfill({ json: u.endsWith("settings") ? { ...SETTINGS, event: "JUZ" } : {} });
    });
  }
  await page.goto(path);
  return sent;
}
const plus = (page: Page, k: string) => page.getByTestId(`counter-${k}`).getByRole("button", { name: /زيادة/ });
const fits = async (page: Page, width: number) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

for (const width of [390, 1300]) {
  test(`الحصاد التلقائيّ: خطأٌ بآيته، والقرار إلزاميّ (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const sent = await setup(page);
    await expect(page.getByText("يحصده مختبِر محايد")).toBeVisible();
    await fits(page, width);
    await page.getByRole("button", { name: "ابدأ", exact: true }).click();

    await plus(page, "WORD").click();
    await page.getByRole("group", { name: "في أيّ آية؟" }).getByRole("button", { name: "٢", exact: true }).click();
    await expect(page.getByTestId("counter-WORD").locator("output")).toHaveText("١");
    await expect(page.locator("path[d^='M10 10']")).toHaveCount(1);
    await plus(page, "HESITATION").click();
    await plus(page, "HESITATION").click();
    await page.getByTestId("counter-HESITATION").getByRole("button", { name: /إنقاص/ }).click();
    await fits(page, width);
    await expect(page.getByRole("button", { name: "إنهاء مبكر وعرض النتيجة" })).toBeDisabled();
    await page.getByRole("button", { name: "الوجه التالي" }).click();
    await page.getByRole("button", { name: "الوجه التالي" }).click();
    await page.getByRole("button", { name: "إنهاء الحصاد", exact: true }).click();

    await expect(page.getByTestId("official")).toHaveText("تميّز");
    const confirm = page.getByRole("button", { name: "اعتمد النتيجة والقرار" });
    await expect(confirm).toBeDisabled();
    await page.getByRole("button", { name: /يبدأ من البداية/ }).click();
    await page.getByRole("combobox").selectOption("STAGE");
    await fits(page, width);
    await confirm.click();
    await expect(page.getByText("سُجّل حصاد طالب أول.")).toBeVisible();
    expect(sent).toEqual([{ url: "/api/students/s1/hasad", method: "POST", body: { stageId: "h59", errors: [{ pageNo: 582, errorType: "WORD", surah: 78, ayah: 2 }], hesitations: [{ faceNo: 582 }], decision: "RESTART", restartFrom: "STAGE" } }]);
  });

  test(`القرعة: العجلة تقف على من اختاره الخادم (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const sent = await setup(page, "/admin/hasad?mode=DRAW");
    await expect(page.getByText("سُحب ١ من ٧")).toBeVisible();
    await fits(page, width);
    await page.getByRole("button", { name: "أدِر القرعة" }).click();
    // «تميم» الثالث من ستّة: وسط قطاعه ١٥٠ درجة، فيقف تحت المؤشّر.
    await expect(page.getByTestId("wheel")).toHaveAttribute("style", new RegExp(`rotate\\(${360 * 6 + 360 - 150}deg\\)`));
    await expect(page.getByTestId("winner")).toHaveText("تميم التجريبي", { timeout: 10_000 });
    await expect(page.getByText("سُحب ٢ من ٧")).toBeVisible();
    await page.getByRole("button", { name: "غائب — أعِده" }).click();
    await expect(page.getByTestId("winner")).toHaveCount(0);
    expect(sent.map((x) => `${x.method} ${x.url}`)).toEqual(["POST /api/hasad/draw", "DELETE /api/hasad/draw/lot1"]);
  });
}

test("رابط اختبار المرحلة القديم يفتح حصاد المرحلة، وتُرسَل كلّ أحزابه", async ({ page }) => {
  const sent = await setup(page, "/admin/stage-exam");
  await expect(page).toHaveURL(/\/admin\/hasad\?mode=STAGE$/);
  await page.getByRole("button", { name: "أجّل أسبوعاً" }).click();
  await expect.poll(() => sent[0]?.body).toEqual({ studentId: "s4", mainStageId: "m1" });
  await page.getByRole("button", { name: "ابدأ حصاد المرحلة" }).click();
  await page.getByRole("button", { name: "الوجه التالي" }).click();
  for (let i = 0; i < 6; i++) {
    await plus(page, "FORGOTTEN_AYAH").click();
    await page.getByRole("group", { name: "في أيّ آية؟" }).getByRole("button", { name: "٣", exact: true }).click();
  }
  await page.getByRole("button", { name: "إنهاء مبكر وعرض النتيجة" }).click(); // صار رسوباً
  await expect(page.getByTestId("official")).toHaveText("رسوب");
  await page.getByRole("button", { name: /يبدأ من البداية/ }).click();
  await page.getByRole("button", { name: "اعتمد النتيجة والقرار" }).click();
  await expect.poll(() => sent[1]?.url).toBe("/api/students/s3/stage-exam");
  const body = sent[1].body as { decision: string; restartFrom: string; hizbs: { stageId: string; errors: unknown[] }[] };
  expect([body.decision, body.restartFrom]).toEqual(["RESTART", "WORST_HIZB"]);
  expect(body.hizbs.map((h) => [h.stageId, h.errors.length])).toEqual([["h60", 0], ["h59", 6]]);
});

test("الحدث التلقائيّ يغيّره المدير، والمعلّم يراه فقط", async ({ page }) => {
  const sent = await setup(page);
  await page.getByLabel("يُجدوَل للطالب عند:").selectOption("JUZ");
  await expect.poll(() => sent[0]?.body).toEqual({ event: "JUZ" });
  await page.unroute("**/api/hasad/overview");
  await page.route("**/api/hasad/overview", (r) => r.fulfill({ json: { ...OVERVIEW, isManager: false } }));
  await page.reload();
  await expect(page.getByText("إتمام كل حزب")).toBeVisible();
  await expect(page.getByLabel("يُجدوَل للطالب عند:")).toHaveCount(0);
});
