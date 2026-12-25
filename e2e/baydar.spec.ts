/** E2E — شاشات البيدر على 360: الطالب، ووليّ الأمر، والإدارة، والجني، ومن يشاهد. كلّ الطلبات مُزوَّرة والأسماء تجريبيّة. */
import { test, expect, type Page, type Route } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });
const fruit = (id: string, nameAr: string, pricePoints: number, x: object = {}) => ({ id, nameAr, descriptionAr: "", imageUrl: null, imageUrls: [], pricePoints, stock: null, categoryId: null, category: null, ...x });
const FRUITS = [
  fruit("f1", "كرة قدم", 260, { stock: 4, categoryId: "c1", category: "رياضة" }), fruit("f2", "قصص الأنبياء", 235, { stock: 6, categoryId: "c2", category: "كتب" }),
  fruit("f3", "دراجة هوائية", 750, { stock: 1, categoryId: "c1", category: "رياضة" }), fruit("f4", "سماعة", 320, { stock: 3, categoryId: "c3", category: "إلكترونيات" }),
];
const sug = (id: string, nameAr: string, status: string, x: object = {}) => ({ id, nameAr, reason: null, status, decisionReason: null, createdAt: "2026-12-20T10:00:00Z", fresh: false, ...x });
const SUGGESTIONS = [sug("s1", "ساعة", "PENDING"), sug("s2", "حقيبة", "APPROVED", { decisionReason: "اقتراح جميل", fresh: true }), sug("s3", "لعبة كبيرة", "REJECTED", { decisionReason: "سعرها مرتفع" })];
const admin = (f: object, x: object) => ({ ...f, sortOrder: 0, scope: "ALL", active: true, priceRiyal: null, fromGuardian: false, only: null, ...x });
const ADMIN_ITEMS = [admin(FRUITS[0], { priceRiyal: 60 }), admin(FRUITS[1], { priceRiyal: 35, scope: "CIRCLES" }), admin(FRUITS[2], { priceRiyal: 550, fromGuardian: true, only: "طالب تجريبي" }), admin(fruit("f5", "قلم", 0, { stock: 20 }), {})];
const KIDS = [{ studentId: "k1", name: "ابن تجريبي أول" }, { studentId: "k2", name: "ابن تجريبي ثانٍ" }];
const SETTINGS = {
  pricing: { add: 200, cap: 3600, budget: 10000 }, budget: { budget: 10000, cost: 450, items: 3, unpriced: 1, unlimited: 0 },
  changes: [{ id: "f1", nameAr: "كرة قدم", priceRiyal: 60, from: 200, to: 260 }, { id: "f2", nameAr: "قصص الأنبياء", priceRiyal: 35, from: 210, to: 235 }],
};

type Me = { roles: string[]; student?: { id: string; state: string } | null };
async function open(page: Page, me: Me, routes: Record<string, unknown | ((r: Route) => unknown)>, path: string) {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", userId: "u1", name: "حساب تجريبي", muddakirStaff: [], student: null, ...me } }));
  await page.route("**/api/me/guarded", (r) => r.fulfill({ json: { students: [] } }));
  for (const [url, v] of Object.entries(routes)) await page.route(url, (r) => (typeof v === "function" ? v(r) : r.fulfill({ json: v })));
  await page.goto(path);
}
async function fits(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const small = await page.locator("main button:visible, main a:visible").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 43.5 && !e.closest("nav, .appshell-header, [role=switch]")).map((e) => `${e.textContent}:${Math.round(e.getBoundingClientRect().height)}`));
  expect(small.filter((x) => !/^(الرئيسة|البيدر|الرئيسية|حدد النقاط):/.test(x))).toEqual([]);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${name}.png`, fullPage: true });
}
const STUDENT: Me = { roles: ["STUDENT"], student: { id: "st1", state: "IN_MARAQI" } };
const bidder = { "**/api/market/bidder*": { items: FRUITS, balance: 300 } };

test("الطالب: رصيده وثماره وما بقي لكلٍّ منها، ويقترح هدية", async ({ page }) => {
  let sent: unknown = null;
  await open(page, STUDENT, { ...bidder, "**/api/market/suggestions": (r: Route) => {
    if (r.request().method() === "POST") { sent = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { suggestion: {} } }); }
    return r.fulfill({ json: { suggestions: SUGGESTIONS } });
  } }, "/bidder");
  await expect(page.getByTestId("student-baydar")).toContainText("300");
  await expect(page.getByTestId("fruits").getByRole("listitem")).toHaveCount(4);
  await expect(page.getByTestId("fruits").getByRole("listitem").nth(2)).toContainText("بقي لك 450 نقطة");
  await expect(page.locator('[data-kind="ball"]')).toHaveCount(2);
  await expect(page.locator('[data-kind="book"]')).toHaveCount(1);
  await expect(page.getByTestId("suggestion").nth(1)).toContainText("اقتراح جميل");
  await fits(page, "student");
  await page.getByRole("button", { name: "اقترح هدية" }).click();
  await page.getByLabel("اسم الهدية").fill("مجهر");
  await page.getByRole("button", { name: "أرسل الاقتراح" }).click();
  await expect.poll(() => sent).toEqual({ nameAr: "مجهر", reason: "" });
});

test("وليّ الأمر: «بيدر أبنائي» لمن له أبناء، وهداياه وحالها، ويهدي حلقة", async ({ page }) => {
  let sent: unknown = null;
  const gift = (id: string, nameAr: string, status: string, x: object = {}) => ({ id, nameAr, imageUrl: null, status, reason: null, only: "ابن تجريبي أول", createdAt: "2026-12-21T10:00:00Z", ...x });
  await open(page, { roles: ["GUARDIAN"] }, {
    ...bidder, "**/api/me/guarded": { students: KIDS }, "**/api/market/suggestions*": { suggestions: SUGGESTIONS.slice(0, 1) },
    "**/api/market/gifts": (r: Route) => {
      if (r.request().method() === "POST") { sent = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { id: "g" } }); }
      return r.fulfill({ json: { gifts: [gift("g1", "ساعة", "PENDING"), gift("g2", "كتاب", "APPROVED", { only: null }), gift("g3", "لعبة", "REJECTED", { reason: "لا تناسب أعمارهم" })], circles: [{ id: "c1", nameAr: "حلقة تجريبية" }] } });
    },
  }, "/bidder");
  await expect(page.getByTestId("my-gifts").getByRole("listitem")).toHaveCount(3);
  await expect(page.getByTestId("my-gifts")).toContainText("السبب: لا تناسب أعمارهم");
  await expect(page.getByTestId("suggestions").getByRole("button")).toHaveCount(0);
  await fits(page, "guardian");
  await page.getByTestId("new-gift").click();
  await page.getByLabel("اسم الهدية").fill("كرة");
  await page.getByLabel("لمن الهدية؟").selectOption("circle");
  await page.getByLabel(/^الحلقة/).selectOption("c1");
  await page.getByLabel("السعر بالريال (اختياري)").fill("60");
  await fits(page, "guardian-new");
  await page.getByRole("button", { name: "أرسل للإدارة" }).click();
  await expect.poll(() => sent).toMatchObject({ nameAr: "كرة", priceRiyal: 60, stock: 1, circleId: "c1", targetStudentId: null });
});

for (const roles of [["TEACHER"], ["DONOR"], ["GUARDIAN"], ["CIRCLE_MANAGER"]])
  test(`${roles[0]} بلا أبناء: يشاهد الثمار فقط`, async ({ page }) => {
    await open(page, { roles }, { "**/api/market/bidder*": { items: FRUITS } }, "/bidder");
    await expect(page.getByTestId("open-baydar").getByRole("listitem")).toHaveCount(4);
    await expect(page.getByText("بيدر أبنائي")).toHaveCount(0);
    await expect(page.getByTestId("fruits").getByRole("link")).toHaveCount(0);
    await fits(page, `view-${roles[0]}`);
  });

test("الإدارة: الميزانية وما ينتظر و«حدد النقاط»، وقبول هديةٍ واقتراح", async ({ page }) => {
  const sent: unknown[] = [];
  const write = (json: unknown) => (r: Route) => { if (r.request().method() !== "GET") { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true } }); } return r.fulfill({ json }); };
  await open(page, { roles: ["CIRCLE_MANAGER"] }, {
    "**/api/admin/market": { items: ADMIN_ITEMS }, "**/api/admin/market/settings": SETTINGS,
    "**/api/admin/market/gifts": write({ gifts: [{ id: "g1", nameAr: "ساعة", imageUrl: null, priceRiyal: 90, suggestedPoints: 290, stock: 1, only: null, audience: "ALL", proposedByName: "ولي أمر تجريبي", createdAt: "2026-12-21T10:00:00Z" }] }),
    "**/api/admin/market/suggestions": write({ pending: [{ ...SUGGESTIONS[0], reason: "أحب الوقت", studentName: "طالب تجريبي", hafiz: true, decidedAt: null }], decided: [] }),
  }, "/admin/market");
  await expect(page.getByTestId("budget")).toContainText("450 ريال من 10,000");
  await expect(page.getByTestId("admin-fruit").nth(3).getByRole("link", { name: "حدد النقاط" })).toBeVisible();
  await expect(page.getByTestId("admin-fruit").nth(3)).toContainText("لا تظهر للطلاب"); // بلا نقاطٍ لا يراها الطالب
  await fits(page, "admin");

  await page.getByTestId("pending-gifts").getByRole("button").click();
  const box = page.getByRole("dialog");
  await expect(box.getByTestId("points")).toHaveValue("290");
  await expect(box.getByRole("button", { name: "رفض" })).toBeDisabled();
  await box.getByTestId("riyal").fill("5000");
  await expect(box.getByTestId("points")).toHaveValue("3600");
  await box.getByTestId("points").fill("400");
  await box.getByRole("button", { name: "قبول" }).click();
  await expect.poll(() => sent[0]).toMatchObject({ id: "g1", action: "approve", priceRiyal: 5000, pricePoints: 400 });

  await page.getByTestId("pending-suggestions").getByRole("button").click();
  await box.getByTestId("riyal").fill("40");
  await expect(box.getByTestId("price-hint")).toContainText("40 ريال + 200 = 240 نقطة");
  await expect(box.getByRole("button", { name: "قبول" })).toBeDisabled();
  await box.getByLabel(/^السبب/).fill("أحسنت");
  await box.getByLabel("لمن تظهر").selectOption("STUDENT");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/admin-decide.png` });
  await box.getByRole("button", { name: "قبول" }).click();
  await expect.poll(() => sent[1]).toMatchObject({ id: "s1", action: "approve", reason: "أحسنت", priceRiyal: 40, pricePoints: 240, stock: 1, showTo: "STUDENT" });
});

test("الإدارة بلا جوائز ولا اقتراحات: لا أرقام للميزانية ولا أقسام فارغة", async ({ page }) => {
  await open(page, { roles: ["SUPER_ADMIN"] }, {
    "**/api/admin/market": { items: [] }, "**/api/admin/market/settings": { ...SETTINGS, budget: { budget: 10000, cost: 0, items: 0, unpriced: 0, unlimited: 0 } },
    "**/api/admin/market/gifts": { gifts: [] }, "**/api/admin/market/suggestions": { pending: [], decided: [] },
  }, "/admin/market");
  await expect(page.getByText("لا جوائز بعد.")).toBeVisible();
  for (const id of ["budget", "pending-gifts", "pending-suggestions"]) await expect(page.getByTestId(id)).toHaveCount(0);
});

test("الإعدادات: «أعد التسعير» يعرض القديم والجديد، ولا يغيّر إلّا ما أُكّد", async ({ page }) => {
  let sent: unknown = null;
  await open(page, { roles: ["CIRCLE_MANAGER"] }, { "**/api/admin/market/settings": (r: Route) => { if (r.request().method() === "POST") sent = r.request().postDataJSON(); return r.fulfill({ json: SETTINGS }); } }, "/admin/market/settings");
  await expect(page.getByTestId("set-cap")).toHaveValue("3600");
  await fits(page, "settings");
  await page.getByTestId("reprice").getByRole("button").click();
  await expect(page.getByRole("dialog")).toContainText("200 ← 260");
  await page.getByRole("dialog").getByRole("checkbox").nth(1).uncheck();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/reprice.png` });
  await page.getByRole("button", { name: "أكّد تغيير 1" }).click();
  await expect.poll(() => sent).toEqual({ changes: [{ id: "f1", from: 200, to: 260 }] });
});

test("إضافة جائزة: السعر بالريال يكتب النقاط فوراً", async ({ page }) => {
  await open(page, { roles: ["CIRCLE_MANAGER"] }, { "**/api/admin/market/settings": SETTINGS, "**/api/admin/market/categories": { categories: [] } }, "/admin/market/new");
  await page.getByTestId("riyal").fill("99.5");
  await expect(page.getByTestId("points")).toHaveValue("300");
  await page.getByTestId("points").fill("120");
  await expect(page.getByTestId("points")).toHaveValue("120");
  await fits(page, "admin-new");
});

test("الجني: لأمين البيدر وحده، برمزٍ ثمّ اختيارٍ ثمّ تأكيد", async ({ page }) => {
  let sent: unknown = null;
  await open(page, { roles: ["SELLER"] }, {
    "**/api/market/lookup*": { studentId: "st1", name: "طالب تجريبي", balance: 300 }, "**/api/market/items*": { items: FRUITS },
    "**/api/market/sell": (r: Route) => { sent = r.request().postDataJSON(); return r.fulfill({ json: { itemName: "كرة قدم", pricePaid: 260, balanceAfter: 40 } }); },
  }, "/sell");
  await fits(page, "sell");
  await page.getByLabel("الرقم الاحتياطيّ").fill("a7k2m9");
  await page.getByRole("button", { name: "بحث" }).click();
  await expect(page.getByTestId("sell-student")).toContainText("300");
  await expect(page.getByRole("button", { name: /دراجة/ })).toBeDisabled();
  await page.getByRole("button", { name: /كرة قدم/ }).click();
  expect(sent).toBeNull();
  await expect(page.getByTestId("sell-confirm")).toContainText("رصيده بعدها 40 نقطة");
  await fits(page, "sell-student");
  await page.getByTestId("sell-confirm").getByRole("button").click();
  await expect(page.getByRole("status")).toContainText("كرة قدم");
  expect(sent).toEqual({ code: "A7K2M9", marketItemId: "f1" });
});

test("الجني لغير أمين البيدر: يُردّ، ولا تبويب له", async ({ page }) => {
  await open(page, { roles: ["CIRCLE_MANAGER"] }, {}, "/sell");
  await expect(page.getByTestId("sell")).toHaveCount(0);
  await expect(page.locator('a[href="/sell"]')).toHaveCount(0);
});

test("صورة الثمرة المرفوعة تظهر كاملةً بلا قصٍّ في كلّ موضع", async ({ page }) => {
  const photo = { imageUrl: null, imageUrls: ["/brand/sections/s3d-5.webp"] };
  const order = { id: "o1", studentName: "طالب تجريبي", itemName: "ساعة", pricePaid: 260, createdAt: "2026-12-20T10:00:00Z", requestedAt: "2026-12-20T10:00:00Z", deliveredAt: null, ...photo };
  const shown = async (name: string) => {
    const img = page.locator("main img[src='/brand/sections/s3d-5.webp']").first();
    await expect(img).toBeVisible();
    expect(await img.evaluate((e: HTMLImageElement) => [getComputedStyle(e).objectFit, e.naturalWidth > 0])).toEqual(["contain", true]);
    await fits(page, name);
  };
  const items = { items: [fruit("f1", "ساعة", 260, photo)], balance: 300 };
  await open(page, STUDENT, { "**/api/market/bidder*": items, "**/api/market/suggestions": { suggestions: [] }, "**/api/market/orders": { orders: [order] } }, "/bidder");
  await shown("photo-student");
  await page.goto("/market/orders");
  await shown("photo-orders");
  await page.unrouteAll();
  await open(page, { roles: ["GUARDIAN"] }, { "**/api/market/bidder*": items, "**/api/me/guarded": { students: KIDS }, "**/api/market/suggestions*": { suggestions: [] }, "**/api/market/gifts": { gifts: [], circles: [] }, "**/api/guardian/market-requests": { requests: [order] } }, "/bidder");
  await shown("photo-guardian");
  await page.goto("/guardian/market-requests");
  await shown("photo-requests");
  await page.unrouteAll();
  await open(page, { roles: ["CIRCLE_MANAGER"] }, { "**/api/admin/market": { items: [admin(items.items[0], {})] }, "**/api/admin/market/settings": SETTINGS, "**/api/admin/market/gifts": { gifts: [] }, "**/api/admin/market/suggestions": { pending: [], decided: [] }, "**/api/admin/market/orders": { orders: [order] } }, "/admin/market");
  await shown("photo-admin");
  await page.goto("/admin/market/orders");
  await expect(page.locator("main img[src='/brand/sections/s3d-5.webp']").first()).toBeVisible();
});

test("إعلان الثمرة: 1080×1350 بعبارةٍ تُعدَّل، ومن لا صورة لها تُطلب صورتها", async ({ page }) => {
  let saved: unknown = null;
  await open(page, { roles: ["CIRCLE_MANAGER"] }, {
    "**/api/admin/market": { items: [admin(fruit("f9", "مجموعة قصص مصوّرة", 1250, { imageUrl: "/brand/sections/s3d-5.webp" }), {}), ADMIN_ITEMS[0]] },
    "**/api/admin/market/settings": (r: Route) => { if (r.request().method() === "PUT") { saved = r.request().postDataJSON(); return r.fulfill({ json: { ...SETTINGS, ...(saved as object) } }); } return r.fulfill({ json: { ...SETTINGS, adText: "احفظ وراجع، واجمع نقاطك، واقطف ثمرتك" } }); },
    "**/api/admin/market/gifts": { gifts: [] }, "**/api/admin/market/suggestions": { pending: [], decided: [] },
  }, "/admin/market");
  const button = (i: number) => page.getByTestId("admin-fruit").nth(i).getByRole("button", { name: "تنزيل إعلان" });
  await button(1).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("ارفع صورة هذه الثمرة");
  await expect(page.getByRole("dialog").getByRole("link", { name: "ارفع صورة" })).toHaveAttribute("href", "/admin/market/f1/edit");
  await page.keyboard.press("Escape");

  await button(0).click();
  const box = page.getByRole("dialog"), ad = box.getByTestId("ad");
  await expect(ad).toHaveAttribute("data-ready", "true");
  expect(await ad.evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([1080, 1350]);
  await box.getByLabel("عبارة الإعلان").fill("عبارة جديدة للإعلان");
  await box.getByRole("button", { name: "احفظ العبارة" }).click();
  await expect.poll(() => saved).toEqual({ adText: "عبارة جديدة للإعلان" });
  const file = page.waitForEvent("download");
  await box.getByRole("button", { name: "تنزيل إعلان" }).click();
  const got = await file;
  expect(got.suggestedFilename()).toBe("baydar.png");
  if (process.env.SHOT) { await page.screenshot({ path: `${process.env.SHOT}/ad-dialog.png` }); await got.saveAs(`${process.env.SHOT}/ad.png`); }
});
