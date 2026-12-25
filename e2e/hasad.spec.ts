/** E2E — الحصاد (الحكم ١٠): المستحقّون، والجلسة بتقدّمها المحفوظ، والمحاولات الثلاث، وشاشات الإدارة، والقرعة. */
import { test, expect, type Page } from "@playwright/test";

const FAKE_SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.mock",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer",
  user: { id: "user-1", email: "a@example.com", role: "authenticated" },
});
const today = new Date().toISOString().slice(0, 10);
const SETTINGS = { failPenalty: 1000, drawFaces: 5 };
const row = (id: string, name: string, kind: string, label: string | null, extra: object = {}) => ({
  id, studentId: `s-${id}`, name, circle: "حلقة النور", kind, label, attemptNo: 1, dueOn: today, absences: 0, absentToday: false, progress: null, approvalId: null, canStart: true, canCancel: false, ...extra,
});
const OVERVIEW = {
  settings: SETTINGS, isManager: true, canEmergency: true, delegates: [], letters: [],
  circles: [{ id: "c1", name: "حلقة النور" }, { id: "c2", name: "حلقة الفجر" }],
  due: [
    row("k1", "طالب أول", "HIZB", "الحزب 59", { attemptNo: 2 }),
    row("k2", "طالب ثانٍ", "SEASONAL", "حصاد الفصل الأول", { progress: { done: 12, total: 40 } }),
    row("k3", "طالب ثالث", "EMERGENCY", null, { canStart: false, canCancel: true }),
    row("k4", "طالب رابع", "STAGE", "المرحلة الأولى", { approvalId: "ap1", canStart: false }),
  ],
  recent: [
    { id: "r1", name: "طالب خامس", circle: "حلقة النور", kind: "HIZB", label: "الحزب 58", on: today, rank: "PASS", attemptNo: 1 },
    { id: "r2", name: "طالب سادس", circle: "حلقة الفجر", kind: "STAGE", label: "المرحلة الأولى", on: today, rank: "FAIL", attemptNo: 3 },
  ],
  seasons: [{ id: "t1", name: "حصاد الفصل الأول", startsOn: today, endsOn: today, cancelled: false, done: 1, students: [
    { studentId: "a", name: "طالب سابع", circle: "حلقة النور", state: "DONE" }, { studentId: "b", name: "طالب ثامن", circle: "حلقة النور", state: "LEFT" }, { studentId: "c", name: "طالب تاسع", circle: "حلقة الفجر", state: "LEFT" },
  ] }],
};
const ATTEMPT = {
  caseId: "k1", attemptId: "at1", studentId: "s-k1", name: "طالب أول", circle: "حلقة النور", kind: "HIZB", label: "الحزب 59", attemptNo: 2,
  steps: [
    { page: 1, group: 60, parts: [{ surah: 1, from: 1, to: 7 }] },
    { page: 604, group: 60, parts: [{ surah: 114, from: 1, to: 6 }] },
    { page: 582, group: 59, parts: [{ surah: 78, from: 1, to: 5 }] },
  ],
  position: 0, reached: 0, plannedSessions: 1, sessionEnds: [2], sessionNo: 1, findings: { errors: [], hesitations: [] },
};
const NAMES = ["أحمد", "بدر", "تميم", "ثامر", "جابر", "حسن", "خالد"].map((name, i) => ({ id: `d${i}`, name: `${name} التجريبي`, drawn: i === 6 }));
const BACKLOG = [["b1", "طالب متجاوز أول"], ["b2", "طالب متجاوز ثانٍ"]].map(([id, name]) => ({ id, name, circle: "حلقة النور", kind: "HIZB", refId: "h60", label: "الحزب 60", hizbs: 3, stages: 0 }));

type Sent = { url: string; method: string; body: unknown };
async function setup(page: Page, path = "/admin/hasad", o: { overview?: object; attempt?: object; outcome?: object } = {}) {
  const sent: Sent[] = [];
  let won = false;
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key);
    };
  }, FAKE_SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/mushaf-asset/**", (r) => (r.request().url().endsWith(".json")
    ? r.fulfill({ json: [{ surahNumber: 1, ayahNumber: 2, polygon: "M10 10 H300 V40 H10 Z" }] })
    : r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="345" height="550"><rect width="345" height="550" fill="#fffdf6"/></svg>' })));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "المدير", roles: ["SUPER_ADMIN"] } }));
  await page.route("**/api/mushaf/faces/*", (r) => {
    const n = Number(r.request().url().split("/").pop());
    return r.fulfill({ json: { page: n, fromSurah: 78, fromAyah: 1, toSurah: 78, toAyah: 5, ayahs: [1, 2, 3, 4, 5].map((ayah) => ({ surah: 78, ayah })), imageUrl: "/mushaf-asset/p.svg", polygonsUrl: "/mushaf-asset/p.json", polygonViewBox: { width: 345, height: 550 } } });
  });
  await page.route("**/api/hasad/**", (r) => {
    const q = r.request(), url = new URL(q.url()).pathname, method = q.method(), body = q.postDataJSON() as { action?: string } | null;
    if (method !== "GET") sent.push({ url, method, body });
    if (url.endsWith("/overview")) return r.fulfill({ json: o.overview ?? OVERVIEW });
    if (url.includes("/cases/")) return r.fulfill({ json: body?.action === "open" ? o.attempt ?? ATTEMPT : body?.action === "finish" ? o.outcome ?? { hasadId: "h", rank: "EXCELLENT", totalErrors: 1, attemptNo: 2, next: "OPEN", penalty: 0 } : { ok: true } });
    if (url.endsWith("/backlog")) return r.fulfill({ json: method === "GET" ? { students: BACKLOG } : { held: 2 } });
    if (url.endsWith("/emergency")) return r.fulfill({ json: method === "GET" ? { students: [{ id: "e1", name: "طالب عاشر", circle: "حلقة النور" }, { id: "e2", name: "طالب آخر", circle: "حلقة الفجر" }] } : { caseId: "x" } });
    if (url.endsWith("/seasons")) return r.fulfill({ json: { id: "t2", students: 24 } });
    if (url.endsWith("/draw") && method === "GET") {
      return r.fulfill({ json: {
        cycle: 3, students: NAMES.map((x) => (won && x.id === "d2" ? { ...x, drawn: true } : x)),
        current: won ? { lotId: "lot1", studentId: "d2", name: "تميم التجريبي", canStart: true, result: null } : null,
      } });
    }
    if (url.includes("/draw/") && method === "GET") return r.fulfill({ json: { pages: [582] } });
    if (url.includes("/draw/") && method === "POST") return r.fulfill({ json: { rank: "FAIL" } });
    if (url.includes("/draw")) won = method === "POST";
    return r.fulfill({ json: { lotId: "lot1", studentId: "d2" } });
  });
  await page.route("**/api/approvals/stage-transitions/*", (r) => { sent.push({ url: new URL(r.request().url()).pathname, method: "POST", body: r.request().postDataJSON() }); return r.fulfill({ json: {} }); });
  await page.goto(path);
  return sent;
}
const fits = async (page: Page, width: number) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }); };
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(name) });
const card = (page: Page, id: string, name: string) => page.getByTestId(id).filter({ hasText: name });

for (const width of [390, 1300]) {
  test(`المستحقّون: النوع والمحاولة، والمختبِر المحايد وحده يبدأ (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const sent = await setup(page);
    await expect(page.getByTestId("due")).toHaveCount(3); // المنتظر للاعتماد في تبويبه
    await expect(card(page, "due", "طالب أول")).toContainText("المحاولة 2 من 3");
    await expect(card(page, "due", "طالب أول")).toContainText("حصاد الحزب");
    await expect(card(page, "due", "طالب ثانٍ")).toContainText("سُمع 12 من 40 وجه");
    await expect(card(page, "due", "طالب ثالث")).toContainText("يحصده مختبِر محايد");
    await fits(page, width);
    await shot(page, `due-${width}`);
    await page.getByRole("button", { name: /^الحصاد الطارئ/ }).click();
    await expect(page.getByTestId("due")).toHaveCount(1);
    await page.getByRole("button", { name: /^الكل/ }).click();
    await card(page, "due", "طالب أول").getByRole("button", { name: "غائب" }).click();
    await expect(page.getByText("سُجّل غيابه، ولا يُحسب محاولة.")).toBeVisible();
    expect(sent).toEqual([{ url: "/api/hasad/cases/k1", method: "POST", body: { action: "absent" } }]);
  });

  test(`الجلسة: من الفاتحة بالترتيب، والخطأ بآيته، والتقدّم يُحفظ (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const sent = await setup(page);
    await card(page, "due", "طالب أول").getByRole("button", { name: "ابدأ" }).click();
    await expect(page.getByTestId("attempt")).toHaveText("المحاولة 2 من 3");
    await expect(page.getByTestId("where")).toContainText("الفاتحة 1–7");
    await btn(page, /^خطأ/).click();
    await page.getByRole("group", { name: "الفاتحة" }).getByRole("button", { name: "2", exact: true }).click();
    await expect(btn(page, /^خطأ/).locator("output")).toHaveText("1");
    await expect(page.locator("path[d^='M10 10']")).toHaveCount(1);
    await btn(page, /^تردّد/).click();
    await btn(page, /^تردّد/).click();
    await btn(page, "تراجع").click();
    await expect(btn(page, /^تردّد/).locator("output")).toHaveText("1");
    await fits(page, width);
    await shot(page, `session-${width}`);
    await expect(btn(page, "أنهِ الحصاد")).toHaveCount(0); // لم يُسمَع كلّه
    await btn(page, "الوجه التالي").click();
    await expect(page.getByTestId("where")).toContainText("الناس");
    const findings = { errors: [{ step: 0, errorType: "WORD", surah: 1, ayah: 2 }], hesitations: [{ step: 0 }] };
    await expect.poll(() => sent.at(-1)?.body).toEqual({ action: "save", attemptId: "at1", position: 1, findings });
    await btn(page, "الوجه التالي").click();
    await btn(page, "أنهِ الحصاد").click();
    await page.getByRole("dialog").getByRole("button", { name: "أنهِ الحصاد" }).click();
    await expect(page.getByTestId("official")).toHaveText("تميّز");
    await expect(page.getByText("عاد حفظه الجديد.")).toBeVisible();
    expect(sent.at(-1)?.body).toEqual({ action: "finish", attemptId: "at1", position: 2, findings });
    await btn(page, "تمّ").click();
    await expect(page.getByTestId("due")).toHaveCount(3);
  });

  test(`القرعة: العجلة تقف على من اختاره الخادم (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const sent = await setup(page, "/admin/hasad?tab=DRAW");
    await expect(page.getByText("سُحب 1 من 7")).toBeVisible();
    await fits(page, width);
    await btn(page, "أدِر القرعة").click();
    // «تميم» الثالث من ستّة: وسط قطاعه ١٥٠ درجة، فيقف تحت المؤشّر.
    await expect(page.getByTestId("wheel")).toHaveAttribute("style", new RegExp(`rotate\\(${360 * 6 + 360 - 150}deg\\)`));
    await expect(page.getByTestId("winner")).toHaveText("تميم التجريبي", { timeout: 10_000 });
    await expect(page.getByText("سُحب 2 من 7")).toBeVisible();
    await btn(page, "غائب — أعِده").click();
    await expect(page.getByTestId("winner")).toHaveCount(0);
    expect(sent.map((x) => `${x.method} ${x.url}`)).toEqual(["POST /api/hasad/draw", "DELETE /api/hasad/draw/lot1"]);
  });
}

test("المحاولة الثالثة: تُختم حين تصير رسوباً، ويُعرض الخصم والبدء من الفاتحة", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, "/admin/hasad", { attempt: { ...ATTEMPT, attemptNo: 3 }, outcome: { hasadId: "h", rank: "FAIL", totalErrors: 6, attemptNo: 3, next: "RESTART", penalty: 400 } });
  await card(page, "due", "طالب أول").getByRole("button", { name: "ابدأ" }).click();
  await expect(page.getByTestId("attempt")).toHaveText("المحاولة 3 من 3");
  for (let i = 0; i < 6; i++) {
    await btn(page, /^خطأ/).click();
    await page.getByRole("group", { name: "الفاتحة" }).getByRole("button", { name: "3", exact: true }).click();
  }
  await expect(page.getByTestId("live")).toHaveText("رسوب");
  await btn(page, "صارت النتيجة رسوباً. أنهِ الحصاد").click();
  await page.getByRole("dialog").getByRole("button", { name: "أنهِ الحصاد" }).click();
  await expect(page.getByText(/يبدأ من الفاتحة ثم الناس/)).toContainText("خُصم 400 نقطة.");
  await shot(page, "restart-390");
});

test("تُستأنف الجلسة من حيث انتهت، و«أكمل لاحقاً» يحفظ قبل أن يخرج", async ({ page }) => {
  const sent = await setup(page, "/admin/hasad", { attempt: { ...ATTEMPT, position: 1, reached: 1, findings: { errors: [], hesitations: [{ step: 0 }] } } });
  await card(page, "due", "طالب ثانٍ").getByRole("button", { name: "أكمل" }).click();
  await expect(page.getByTestId("where")).toContainText("الناس");
  await btn(page, /^تردّد/).click();
  await btn(page, "أكمل لاحقاً").click();
  await expect(page.getByTestId("due")).toHaveCount(3);
  expect(sent.at(-1)).toMatchObject({ body: { action: "save", position: 1, findings: { hesitations: [{ step: 0 }, { step: 1 }] } } });
});

test("رابط اختبار المرحلة القديم يفتح اعتماد المرحلة، والرفض بسبب", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sent = await setup(page, "/admin/stage-exam");
  await expect(page).toHaveURL(/\/admin\/hasad\?tab=APPROVAL$/);
  await expect(page.getByTestId("waiting")).toContainText("طالب رابع");
  await shot(page, "approval-390");
  await btn(page, "أعِده إلى الحصاد").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "أعِده إلى الحصاد" })).toBeDisabled();
  await dialog.getByRole("textbox").fill("يراجع الحزب الأخير");
  await dialog.getByRole("button", { name: "أعِده إلى الحصاد" }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ url: "/api/approvals/stage-transitions/ap1", method: "POST", body: { decision: "REJECTED", note: "يراجع الحزب الأخير" } });
  await btn(page, "اعتمد الانتقال").click();
  await expect(page.getByText("عاد حفظ طالب رابع.")).toBeVisible();
});

test("الإدارة: النتائج، وفتح الفصليّ لحلقات، والطارئ، والإيقاف الجماعيّ", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sent = await setup(page);
  await tab(page, "النتائج").click();
  await page.getByRole("button", { name: /^الراسبون/ }).click();
  await expect(page.getByTestId("recent")).toHaveCount(1);
  await expect(page.getByTestId("recent")).toContainText("المحاولة 3 من 3");

  await tab(page, "الحصاد الفصلي").click();
  await expect(page.getByTestId("season")).toContainText("حُصد 1 من 3");
  await page.getByTestId("season").getByText("بقي").click();
  await expect(page.getByText("طالب ثامن")).toBeVisible();
  await fits(page, 390);
  await shot(page, "seasons-390");
  await btn(page, "+ افتح حصاداً فصلياً").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("اسم الفصل").fill("الفصل الثاني");
  await dialog.getByLabel("ينتهي").fill("2099-01-10");
  await dialog.getByRole("button", { name: "حلقات مختارة" }).click();
  await expect(dialog.getByRole("button", { name: "افتح حصاداً فصلياً" })).toBeDisabled();
  await dialog.getByLabel("حلقة الفجر").check();
  await shot(page, "season-open-390");
  await dialog.getByRole("button", { name: "افتح حصاداً فصلياً" }).click();
  await expect(page.getByText("فُتح الفصل لعدد 24 من الطلاب.")).toBeVisible();
  expect(sent.at(-1)?.body).toMatchObject({ name: "الفصل الثاني", endsOn: "2099-01-10", circleIds: ["c2"] });

  await tab(page, "المستحقّون").click();
  await btn(page, "⚡ ابدأ حصاداً طارئاً").click();
  await dialog.getByRole("searchbox").fill("عاشر");
  await dialog.getByRole("radio").check();
  await dialog.getByRole("button", { name: "أوقفه للحصاد" }).click();
  await expect(page.getByText("أُوقف طالب عاشر للحصاد الطارئ.")).toBeVisible();

  await tab(page, "تجاوزوا بلا حصاد").click();
  await expect(page.getByTestId("backlog")).toHaveCount(2);
  await page.getByLabel("اختر الكل").check();
  await shot(page, "backlog-390");
  await fits(page, 390);
  await btn(page, "أوقفه للحصاد").click();
  await dialog.getByRole("button", { name: "أوقفه للحصاد" }).click();
  await expect(page.getByText("أُوقف 2 للحصاد.")).toBeVisible();
  expect(sent.at(-1)).toEqual({ url: "/api/hasad/backlog", method: "POST", body: { studentIds: ["b1", "b2"] } });
});

test("المعلّم: لا تبويبات إدارة، وتصله رسالة من بدأ من الفاتحة", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, "/admin/hasad?tab=BACKLOG", { overview: { ...OVERVIEW, isManager: false, canEmergency: false, seasons: [], due: OVERVIEW.due.map((r) => ({ ...r, canStart: false, canCancel: false })), letters: [{ studentId: "z", name: "طالب مثابر", circle: "حلقة النور", on: today }] } });
  await expect(page.getByTestId("letter")).toContainText("طالب مثابر");
  await expect(page.getByRole("tab")).toHaveCount(3);
  await expect(btn(page, "ابدأ")).toHaveCount(0);
  await expect(btn(page, "⚡ ابدأ حصاداً طارئاً")).toHaveCount(0);
  await shot(page, "teacher-390");
});

test("القرعة تدريبٌ: تُسمَع أوجهها بلا محاولةٍ ولا عقوبة", async ({ page }) => {
  const sent = await setup(page, "/admin/hasad?tab=DRAW");
  await btn(page, "أدِر القرعة").click();
  await btn(page, "ابدأ تدريبه").click({ timeout: 10_000 });
  await expect(page.getByTestId("attempt")).toHaveCount(0);
  await btn(page, /^تردّد/).click();
  await btn(page, "أنهِ الحصاد").click();
  await page.getByRole("dialog").getByRole("button", { name: "أنهِ الحصاد" }).click();
  await expect(page.getByText("تدريب بلا أثر على الحفظ والنقاط.")).toBeVisible();
  expect(sent.at(-1)).toEqual({ url: "/api/hasad/draw/lot1", method: "POST", body: { errors: [], hesitations: [{ faceNo: 582 }] } });
});
