/** شاشة الحافظ: الخطوات وشاشة التكرار (بلا اتّصال) والقضاء والورد، على 390px نهاراً وليلاً. بياناتٌ وهميّة. */
import { expect, test, type Page } from "@playwright/test";

const TODAY = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Riyadh" }).slice(0, 10);
const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "hafiz-screen", role: "authenticated" },
});
const PLAN = {
  dayDate: TODAY, reviewOnly: false, excused: false, yesterday: [] as number[], newFaces: [6], ribat: [2, 3, 4], reviewSlice: [1],
  newRange: { fromSurah: 2, fromAyah: 30, toSurah: 2, toAyah: 38 }, linkingAyah: { surah: 2, ayah: 38 }, yesterdayLinkingAyah: null,
  openTreatments: [] as object[], makeup: null as object | null,
};
const VIEW = {
  dayDate: TODAY, track: 1, reviewOnly: false, status: "ACTIVE", phase: "MEMORIZE", ward: null as object | null,
  stage: { number: 1, startJuz: 1, endJuz: 5, faceInStage: 6, stageTotal: 101, currentPage: 6 },
  meeting: { day: "WEDNESDAY", facesToRead: 5 }, plan: PLAN,
  settings: { newReps: 5, firstCleanReps: 3, yesterdayReps: 2, treatmentLineReps: 2 },
  trackChange: { tracks: [1, 2, 3], pendingTrack: null, effectiveFrom: null, requestedTrack: null }, stageProgress: null,
  gami: { streakCurrent: 4, streakLongest: 7, badgeCount: 1, latestBadge: { nameAr: "وسام تجريبي", emoji: "🏅", kind: "FIRST_DAY" } },
};
const WARD = {
  dayDate: TODAY, phase: "TATHBIT", degreeNo: 2, dailyJuz: 2, khatmaInDegree: 0, cumulativeKhatmat: 3, finishedLadder: false, status: "ACTIVE", reminderDay: "WEDNESDAY",
  wards: [{ fromJuz: 3, toJuz: 4, fromSurah: 2, fromAyah: 253, toSurah: 4, toAyah: 23 }, { fromJuz: 5, toJuz: 6, fromSurah: 4, fromAyah: 24, toSurah: 5, toAyah: 81 }],
};

interface Ev { type: string; occurredAt: string; payload: Record<string, unknown> | null }
async function open(page: Page, view: object = VIEW, theme = "light"): Promise<Ev[]> {
  const sent: Ev[] = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(([session, t]) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
      return key === "albrrak.theme" ? t : orig.call(this, key);
    };
  }, [SESSION, theme]);
  await page.route("**/api/me", (r) => r.fulfill({ json: { id: "hafiz-screen", name: "حافظ تجريبي", roles: ["STUDENT"], muddakirStaff: [], isMuddakirHafiz: true } }));
  await page.route("**/api/muddakir/today**", (r) => r.fulfill({ json: view }));
  await page.route("**/api/muddakir/events**", (r) => { sent.push(...(r.request().postDataJSON() as { events: Ev[] }).events); return r.fulfill({ json: { processed: 1 } }); });
  await page.goto("/muddakir");
  await expect(page.getByTestId("hafiz-hero")).toBeVisible({ timeout: 15_000 });
  return sent;
}
const circle = (page: Page) => page.getByRole("dialog").getByRole("button", { name: /^تكرار/ });
const isOpen = (page: Page, key: string) => page.getByTestId(`step-${key}`).getByRole("button").first().getAttribute("aria-expanded");

test("التكرار بلا اتّصال: أخطأت تُصفّر الثلاث الأولى، وتراجع يُنقص، ثمّ تُفتح الخطوة التالية", async ({ page, context }) => {
  const sent = await open(page);
  const hero = page.getByTestId("hafiz-hero");
  await expect(hero).toContainText("0/4");
  await expect(page.getByText("متّصل", { exact: true })).toBeVisible();
  await context.setOffline(true);
  await expect(page.locator(".appshell-header")).toContainText("بلا إنترنت");

  await page.getByRole("button", { name: "ابدأ التكرار 5 مرات" }).click();
  const dialog = page.getByRole("dialog");
  await expect(circle(page)).toContainText("ابدأ");
  await expect(dialog).toContainText("أول 3 مرات يجب أن تكون صحيحة");
  await expect(dialog).toContainText("الآية الرابطة: البقرة 38");
  await circle(page).click(); await circle(page).click();
  await expect(circle(page)).toContainText("2");
  await dialog.getByRole("button", { name: "أخطأت" }).click();
  await expect(circle(page)).toContainText("ابدأ");
  await expect(dialog).toContainText("أخطاء التكرار: 1");
  for (let i = 0; i < 4; i++) await circle(page).click();
  await dialog.getByRole("button", { name: "أخطأت" }).click();
  await expect(circle(page)).toContainText("4");
  await dialog.getByRole("button", { name: "تراجع" }).click();
  await expect(circle(page)).toContainText("3");

  // رجوع الجوال يغلقها والعدّ محفوظ، ثمّ الإكمال.
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "أكمل التكرار: 3 من 5" }).click();
  await circle(page).click(); await circle(page).click();
  await expect(dialog).toContainText("أتممت التكرار");
  await dialog.getByRole("button", { name: "رجوع إلى خطواتك" }).first().click();
  await expect(dialog).toHaveCount(0);
  await expect(hero).toContainText("1/4");
  expect(await isOpen(page, "new")).toBe("false");
  expect(await isOpen(page, "ribat")).toBe("true");
  expect(sent).toEqual([]);

  await context.setOffline(false);
  // الطابور لا يحفظ ترتيب الإرسال؛ الخادم يرتّب بوقت الحدث.
  const inTime = () => [...sent].sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt)).map((e) => e.type);
  await expect.poll(inTime).toEqual([...Array(2).fill("NEW_REP"), "NEW_ERROR", ...Array(4).fill("NEW_REP"), "NEW_ERROR", "NEW_UNDO", ...Array(2).fill("NEW_REP")]);
  expect(sent.every((e) => e.payload?.page === 6)).toBe(true);
});

test("الخطوات: الحاليّة وحدها مفتوحة، وغيرها بالضغط، ثمّ الإتمام", async ({ page }) => {
  const sent = await open(page, { ...VIEW, plan: { ...PLAN, yesterday: [5], openTreatments: [{ page: 3, lineNo: 7, source: "SUPERVISOR" }] } });
  const keys = ["yesterday", "new", "ribat", "review", "errors"];
  const states = async () => Promise.all(keys.map((k) => isOpen(page, k)));
  expect(await page.locator("ol h3").allTextContents()).toEqual(["تكرار الأمس", "الحفظ الجديد", "الربط", "المراجعة", "علاج الأخطاء"]);
  expect(await states()).toEqual(["true", "false", "false", "false", "false"]);
  await page.getByTestId("step-review").getByRole("button").first().click();
  expect(await states()).toEqual(["false", "false", "false", "true", "false"]);
  await page.getByRole("button", { name: "أتممت المراجعة" }).click();
  await expect(page.getByTestId("hafiz-hero")).toContainText("1/5");

  await page.getByTestId("step-yesterday").getByRole("button").first().click();
  await page.getByRole("button", { name: "ابدأ التكرار مرتين" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "أخطأت" })).toHaveCount(0);
  await circle(page).click(); await circle(page).click();
  await page.keyboard.press("Escape");
  expect(await isOpen(page, "new")).toBe("true");

  await page.getByTestId("step-errors").getByRole("button").first().click();
  await page.getByTestId("step-errors").getByRole("button", { name: /ابدأ التكرار/ }).click();
  await circle(page).click();
  await page.keyboard.press("Escape");
  // بقيت خطوات: تأكيدٌ يذكر عددها، والرجوع لا يسجّل شيئاً.
  await page.getByRole("button", { name: "إتمام اليوم" }).click();
  const early = page.getByRole("dialog", { name: "لم تكتمل خطواتك" });
  await expect(early).toContainText("بقي عليك 3 خطوات");
  expect(await early.getByRole("listitem").allTextContents()).toEqual(["الحفظ الجديد", "الربط", "علاج الأخطاء"]);
  await early.getByRole("button", { name: "رجوع إلى خطواتك" }).click();
  await expect(early).toHaveCount(0);
  await expect.poll(() => sent.length).toBe(4);
  await page.getByRole("button", { name: "إتمام اليوم" }).click();
  await early.getByRole("button", { name: "أتمم اليوم مع ذلك" }).click();
  await expect(page.getByRole("button", { name: "اكتمل اليوم" })).toBeDisabled();
  await expect(page.getByTestId("hafiz-hero")).toContainText("2/5"); // ما لم يُنجز لا يُعلَّم تامّاً
  await expect.poll(() => sent.length).toBe(5);
  sent.sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt));
  expect(sent.map((e) => e.type)).toEqual(["REVIEW_DONE", "YESTERDAY_REP", "YESTERDAY_REP", "TREATMENT_REP", "DAY_COMPLETE"]);
  expect(sent[3].payload).toEqual({ page: 3, lineNo: 7 });
});

test("الإتمام بعد إكمال الخطوات بلا رسالة، والخطوة الفارغة لا تُعدّ باقية", async ({ page }) => {
  const sent = await open(page, { ...VIEW, plan: { ...PLAN, newFaces: [], ribat: [2], reviewSlice: [] } });
  await page.getByRole("button", { name: "إتمام اليوم" }).click();
  await expect(page.getByRole("dialog")).toContainText("بقي عليك خطوة واحدة");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "أتممت الربط" }).click();
  await page.getByRole("button", { name: "إتمام اليوم" }).click();
  await expect(page.getByRole("button", { name: "اكتمل اليوم" })).toBeDisabled();
  await expect.poll(() => sent.map((e) => e.type).sort()).toEqual(["DAY_COMPLETE", "RIBAT_DONE"]);
});

test("يومٌ أُتمّ من جهازٍ آخر يظهر تامّاً", async ({ page }) => {
  await open(page, { ...VIEW, status: "COMPLETE" });
  await expect(page.getByTestId("hafiz-hero")).toContainText("4/4");
  await expect(page.getByRole("button", { name: "اكتمل اليوم" })).toBeDisabled();
});

test.describe("تعديل المدير للموضع والشاشة مفتوحة", () => {
  test.use({ serviceWorkers: "block" }); // وإلّا تولّى عامل الخدمة الطلب فتجاوز البيانات الوهميّة
  test("يصل عند العودة إلى التطبيق ولا يُحسب عدٌّ سبقه، وتعذّر التحديث لا يمسح الشاشة", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "ابدأ التكرار 5 مرات" }).click();
    await circle(page).click(); await circle(page).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "أكمل التكرار: 2 من 5" })).toBeVisible();
    const comeBack = async () => {
      const answered = page.waitForResponse("**/api/muddakir/today**");
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await answered;
    };
    await page.route("**/api/muddakir/today**", (r) => r.fulfill({ status: 500, json: {} }));
    await comeBack();
    await page.waitForTimeout(300);
    await expect(page.getByRole("button", { name: "أكمل التكرار: 2 من 5" })).toBeVisible();

    await page.route("**/api/muddakir/today**", (r) => r.fulfill({ json: { ...VIEW, positionSetAt: new Date().toISOString() } }));
    await comeBack();
    await expect(page.getByRole("button", { name: "ابدأ التكرار 5 مرات" })).toBeVisible();
  });
});

test("قضاء الأمس والعذر وتغيير المسار وموضع الخطأ", async ({ page }) => {
  const sent = await open(page, { ...VIEW, plan: { ...PLAN, makeup: { forDate: "2026-12-01", newFromPage: 5, newToPage: 5 } } });
  await page.getByRole("button", { name: "اقضِه الآن" }).click();
  await expect(page.getByTestId("makeup")).toContainText("الوجه 5");
  expect(sent).toEqual([]); // الفتح لا يسجّل القضاء
  await page.getByRole("button", { name: "أتممت القضاء" }).click();
  await expect(page.getByTestId("makeup")).toContainText("تمّ قضاء الأمس");

  await page.getByRole("button", { name: "تغيير المسار" }).click();
  await page.getByRole("dialog").getByLabel("تغيير المسار").last().selectOption("2");
  await page.getByRole("button", { name: "اطلب تغيير المسار" }).click();
  await expect(page.getByRole("dialog")).toContainText("بانتظار مدير مُدَّكِر");
  await page.keyboard.press("Escape");

  await page.getByTestId("step-ribat").getByRole("button").first().click();
  await page.getByRole("button", { name: "سجّل موضع خطأ" }).click();
  await page.getByPlaceholder("الصفحة").fill("3"); await page.getByPlaceholder("السطر").fill("7");
  await page.getByRole("dialog").getByRole("button", { name: "حفظ" }).click();

  await page.getByRole("button", { name: "عندي عذر" }).click();
  await page.getByRole("button", { name: "مرض" }).click();
  await expect(page.getByTestId("step-new")).toContainText("سُجّل عذرك");
  await expect.poll(() => sent.map((e) => [e.type, e.payload])).toEqual([
    ["MAKEUP_COMPLETE", { makeupForDate: "2026-12-01" }], ["TRACK_CHANGE_REQUEST", { track: 2 }],
    ["ERROR_OPEN", { page: 3, lineNo: 7, source: "RIBAT" }], ["EXCUSE", { reason: "ILLNESS" }],
  ]);
});

test("وضع المراجعة فقط: لا حفظ جديد، والربط هو الخطوة الأولى", async ({ page }) => {
  await open(page, { ...VIEW, reviewOnly: true, plan: { ...PLAN, reviewOnly: true, newFaces: [] } });
  await expect(page.getByTestId("step-new")).toContainText("وضع المراجعة: لا حفظ جديد");
  expect(await isOpen(page, "ribat")).toBe("true");
  await expect(page.getByText("ستقرأ 5 أوجه على مشرفك.")).toBeVisible();
});

test("ورد التثبيت: الفائت أوّلاً ثمّ ورد اليوم", async ({ page }) => {
  const sent = await open(page, { ...VIEW, phase: "TATHBIT", ward: WARD });
  await expect(page.getByTestId("hafiz-hero")).toContainText("0/2");
  await expect(page.getByTestId("step-ward-0")).toContainText("فائتُ الأمس");
  await page.getByRole("button", { name: "إتمام الورد" }).click();
  await expect(page.getByTestId("hafiz-hero")).toContainText("1/2");
  expect(await isOpen(page, "ward-1")).toBe("true");
  await page.getByRole("button", { name: "إتمام الورد" }).click();
  await expect(page.getByTestId("hafiz-hero")).toContainText("2/2");
  await expect.poll(() => sent.map((e) => e.type)).toEqual(["WARD_COMPLETE", "WARD_COMPLETE"]);
});

/** ما يخالف الشكل المتّفق عليه: زرٌّ أقلّ من 44px، أو تباينٌ دون ٤٫٥، أو رمزٌ تعبيريّ، أو تمريرٌ أفقيّ. */
const faults = (page: Page, root: string) => page.locator(root).last().evaluate((el) => {
  type C = [number, number, number, number];
  const parse = (s: string): C => { const [r, g, b, a = 1] = s.match(/[\d.]+/g)!.map(Number); return [r, g, b, a]; };
  const lum = (c: C) => [0.2126, 0.7152, 0.0722].reduce((sum, w, i) => { const v = c[i] / 255; return sum + w * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0);
  const bgOf = (n: Element | null): C => {
    if (!n) return [255, 255, 255, 1];
    const own = parse(getComputedStyle(n).backgroundColor);
    if (own[3] === 1) return own;
    const under = bgOf(n.parentElement);
    return [0, 1, 2].map((i) => own[i] * own[3] + under[i] * (1 - own[3])).concat(1) as C;
  };
  const shown = [...el.querySelectorAll<HTMLElement>("*")].filter((n) => n.getClientRects().length);
  const out: string[] = [];
  for (const n of shown) {
    const r = n.getBoundingClientRect(), text = n.textContent!.trim().slice(0, 30);
    if (n.matches("button, select, input, a") && (r.height < 44 || r.width < 44)) out.push(`صغير ${Math.round(r.width)}×${Math.round(r.height)}: ${text}`);
    if ([...n.childNodes].some((c) => c.nodeType === 3 && c.textContent!.trim()) && !n.closest("button:disabled")) {
      const [a, b] = [lum(parse(getComputedStyle(n).color)), lum(bgOf(n))].sort((x, y) => y - x);
      if ((a + 0.05) / (b + 0.05) < 4.5) out.push(`تباين ${((a + 0.05) / (b + 0.05)).toFixed(1)}: ${text}`);
      if (!/IBM Plex Sans Arabic/i.test(getComputedStyle(n).fontFamily)) out.push(`خطّ: ${text}`);
    }
  }
  if (/\p{Emoji_Presentation}|\uFE0F/u.test((el as HTMLElement).innerText)) out.push("رمزٌ تعبيريّ");
  if (document.documentElement.scrollWidth > window.innerWidth) out.push("تمريرٌ أفقيّ");
  return out;
});

for (const theme of ["light", "dark"]) {
  test(`الشكل ${theme}: أزرارٌ كافية وتباينٌ وخطّ IBM وبلا رموز`, async ({ page }) => {
    await open(page, { ...VIEW, plan: { ...PLAN, yesterday: [5], makeup: { forDate: "2026-12-01", newFromPage: 5, newToPage: 5 }, openTreatments: [{ page: 3, lineNo: 7, source: "REVIEW" }] } }, theme);
    for (const key of ["yesterday", "new", "ribat", "review", "errors"]) {
      if ((await isOpen(page, key)) !== "true") await page.getByTestId(`step-${key}`).getByRole("button").first().click();
      expect(await faults(page, ".appshell-main")).toEqual([]);
    }
    await page.getByRole("button", { name: "إتمام اليوم" }).click();
    expect((await faults(page, "[role=dialog]")).filter((f) => !f.endsWith(": ×"))).toEqual([]); // × من النافذة المشتركة
    await page.keyboard.press("Escape");
    await page.getByTestId("step-new").getByRole("button").first().click();
    await page.getByTestId("step-new").getByRole("button", { name: /ابدأ التكرار/ }).click();
    expect(await faults(page, "[role=dialog]")).toEqual([]);
    for (let i = 0; i < 5; i++) await circle(page).click();
    expect(await faults(page, "[role=dialog]")).toEqual([]);
  });
}
