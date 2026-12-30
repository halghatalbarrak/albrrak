/**
 * §٢ — رئيسيّة الإدارة: الترتيب، وجدول رفع المعلّمين، وزرّ «الرئيسية». بيانات وهميّة.
 */
import { test, expect, type Page } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1" },
});

const TODAY = "2026-12-23";
const cell = (date: string, status: string, uploadedAt: string | null = null) => ({ date, status, uploadedAt });
const HOME = {
  today: TODAY, now: `${TODAY}T14:45:00.000Z`,
  monthDays: ["2026-12-20", "2026-12-21", "2026-12-22", TODAY, "2026-12-24", "2026-12-25"],
  deadline: { delayMinutes: 60, slotEnds: { ASR: "17:30", MAGHRIB: "19:30", ISHA: "21:30" }, circleEnds: {} },
  uploads: [{
    circleId: "c1", circleName: "حلقة تجريبية", teacherName: "معلّم تجريبي", timeSlot: "ASR", todayDeadline: `${TODAY}T15:30:00.000Z`,
    uploaded: 2, due: 3, late: 1, missed: 1, pct: 67,
    cells: [cell("2026-12-20", "ok", "2026-12-20T14:12:00.000Z"), cell("2026-12-21", "late", "2026-12-21T18:40:00.000Z"), cell("2026-12-22", "miss"), cell(TODAY, "today"), cell("2026-12-24", "none"), cell("2026-12-25", "none")],
  }],
  circles: [], comparison: { week: [], month: [] }, followUp: [], followUpTotal: 0,
  kpis: {
    students: 28, newThisMonth: 2, circles: 1, present: 24, recorded: 28, attendancePct: 86, avgAttendancePct: 82, mastered: 19, hifzFaces: 46, reviewFaces: 112,
    notUploaded: [], requests: { applications: 0, deliveries: 0, gifts: 0, approvals: 0 }, points: 0, pointsSpent: 0,
  },
  khatmah: [],
  programs: { maraqi: 0, qaidah: 0, awaitingTest: 0, completed: 0, avgAge: null, withGuardian: 0, juz: 0 },
  stars: [], event: null, requests: [], notes: [], week: [], market: { toDeliver: 0, awaitingGuardian: 0, spentThisWeek: 0, soldOut: 0 },
};

async function open(page: Page, url: string, roles: string[], locale = "ar", home: object = HOME) {
  await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  await page.addInitScript((s) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith("sb-") && key.endsWith("-auth-token") ? s : orig.call(this, key);
    };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "مدير تجريبي", roles, muddakirStaff: [] } }));
  await page.route("**/api/admin/home", (r) => r.fulfill({ json: home }));
  await page.goto(url);
}

for (const role of ["SUPER_ADMIN", "TECH_ADMIN", "CIRCLE_MANAGER"]) {
  test(`${role}: «/» يفتح رئيسيّة الإدارة، وزرّ «الرئيسية» إليها`, async ({ page }) => {
    await open(page, "/", [role]);
    await expect(page).toHaveURL(/\/admin$/, { timeout: 10_000 });
    await expect(page.getByRole("link", { name: "الرئيسية", exact: true }).first()).toHaveAttribute("href", "/admin");
  });
}

test("ما يحتاجه اليوم أوّلاً، ثمّ المؤشّرات، ثمّ جدول الرفع", async ({ page }) => {
  await open(page, "/admin", ["SUPER_ADMIN"]);
  const kpis = page.getByTestId("home-kpis");
  await expect(kpis.getByRole("link")).toHaveCount(4, { timeout: 10_000 });
  expect(await page.getByTestId("home-today").evaluate((el) => !!(el.compareDocumentPosition(document.querySelector("[data-testid=home-kpis]")!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  expect(await kpis.evaluate((el) => (el.nextElementSibling as HTMLElement).dataset.testid)).toBe("upload-table");
});

test("اليوم ليس يوم حلقة: أوّل عمودٍ آخرُ يوم حلقةٍ ثمّ الأقدم", async ({ page }) => {
  const monthDays = HOME.monthDays.filter((d) => d !== TODAY);
  await open(page, "/admin", ["SUPER_ADMIN"], "ar", { ...HOME, monthDays, uploads: HOME.uploads.map((u) => ({ ...u, cells: u.cells.filter((c) => c.date !== TODAY) })) });
  const heads = page.getByTestId("upload-table").locator("thead th");
  await expect(heads).toHaveCount(5, { timeout: 10_000 }); // الأسماء، وثلاثة أيّامٍ مضت، والالتزام
  const day = (iso: string) => new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { day: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
  for (const [i, iso] of ["2026-12-22", "2026-12-21", "2026-12-20"].entries()) await expect(heads.nth(i + 1)).toContainText(day(iso));
});

test("خانة الرفع تبيّن تاريخها وحالتها ووقتها، والالتزام دون 85% أحمر", async ({ page }) => {
  await open(page, "/admin", ["SUPER_ADMIN"]);
  const table = page.getByTestId("upload-table");
  const late = table.getByRole("button", { name: /رفع متأخراً.*وقت الرفع/ });
  await expect(late).toHaveText("م", { timeout: 10_000 });
  await late.hover();
  await expect(page.getByRole("tooltip")).toContainText("9:40");
  const [rate, danger] = await Promise.all([
    table.getByText("67%").evaluate((el) => getComputedStyle(el).color),
    page.evaluate(() => { const i = document.createElement("i"); i.style.color = "var(--color-danger)"; document.body.append(i); return getComputedStyle(i).color; }),
  ]);
  expect(rate).toBe(danger);
});

test("تعديل موعد الرفع يُرسل القيم الجديدة", async ({ page }) => {
  let body: unknown;
  await page.route("**/api/admin/upload-deadline", (r) => { body = r.request().postDataJSON(); return r.fulfill({ json: { deadline: HOME.deadline } }); });
  await open(page, "/admin", ["SUPER_ADMIN"]);
  await page.getByRole("button", { name: /موعد الرفع/ }).click();
  await page.getByLabel("المهلة بالدقائق").fill("45");
  await page.getByRole("button", { name: "احفظ" }).click();
  await expect.poll(() => body).toMatchObject({ delayMinutes: 45, slotEnds: { ASR: "17:30" } });
});

for (const locale of ["ar", "en", "ru"]) {
  test(`390px بلغة ${locale}: الصفحة لا تتمرّر أفقيّاً`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "/admin", ["SUPER_ADMIN"], locale);
    await expect(page.getByTestId("upload-table")).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  });
}

test("يومٌ رفعه البديل: علامةٌ في الجدول واسمه في وصفه", async ({ page }) => {
  await open(page, "/login", ["SUPER_ADMIN"]);
  await page.unroute("**/api/admin/home");
  const [row] = HOME.uploads;
  const cells = row.cells.map((x, i) => (i ? x : { ...x, onBehalf: "بديل تجريبي" }));
  await page.route("**/api/admin/home", (r) => r.fulfill({ json: { ...HOME, uploads: [{ ...row, cells }] } }));
  await page.goto("/admin");
  const table = page.getByTestId("upload-table");
  await expect(table.getByRole("button", { name: /بالإنابة: بديل تجريبي/ })).toHaveCount(1, { timeout: 10_000 });
  await expect(table.getByText("رفعه البديل")).toBeVisible();
});

test("تاريخ الختمة في الرئيسيّة: هجريٌّ وميلاديٌّ كاملان مع التنبيه", async ({ page }) => {
  await open(page, "/login", ["SUPER_ADMIN"]);
  await page.unroute("**/api/admin/home");
  const khatm = { kind: "DATE", date: "2028-05-24", remainingUnits: 300, previousDate: null, donePct: 40, holidaysThrough: null };
  await page.route("**/api/admin/home", (r) => r.fulfill({ json: { ...HOME, khatmah: [{ studentId: "s1", name: "طالب تجريبي", circleName: "حلقة تجريبية", teacherName: "معلّم تجريبي", trackName: "مسار", juz: 20, remainingFaces: 200, khatm }] } }));
  await page.goto("/admin");
  const date = page.getByTestId("khatm-card");
  await expect(date).toContainText("الأربعاء 29 ذو الحجة 1449هـ", { timeout: 10_000 });
  await expect(date).toContainText("24 مايو 2028م");
  await expect(date).toContainText("لم تُحسب الإجازات السنوية");
});

// ── مقارنة الحلقات ──
const cmp = (id: string, name: string, pct: number, change: number | null, uploadedDays = 4) => {
  const all = <T,>(v: T) => ({ attendance: v, hifz: v, tarseekh: v, murajaah: v });
  return { circleId: id, name, classDays: 4, uploadedDays, pct: all(pct), change: all(change) };
};
const COMPARISON = {
  week: [cmp("c1", "حلقة أولى", 74, -3), cmp("c2", "حلقة ثانية باسمٍ أطول قليلاً", 82, 6), cmp("c3", "حلقة ثالثة", 45, 0, 2)],
  month: [cmp("c1", "حلقة أولى", 90, null), cmp("c2", "حلقة ثانية باسمٍ أطول قليلاً", 60, 1)],
};

test("مقارنة الحلقات: مرتّبةٌ بنسبها وتغيّرها، والأسبوع أو الشهر، وشرح الحساب", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page, "/admin", ["SUPER_ADMIN"], "ar", { ...HOME, comparison: COMPARISON });
  const box = page.getByTestId("circles-compare");
  await expect(page.getByText("آخر 14 يوم")).toHaveCount(0);
  const card = box.getByTestId("compare-attendance");
  await expect(card.getByRole("link")).toHaveText(["حلقة ثانية باسمٍ أطول قليلاً", "حلقة أولى", "حلقة ثالثة"], { timeout: 10_000 });
  await expect(card).toContainText("82%");
  await expect(card.getByLabel("زاد 6")).toHaveText("▲ 6");
  await expect(card.getByLabel("نقص 3")).toHaveText("▼ 3");
  await expect(card.getByLabel("بلا تغير")).toHaveText("=");
  await expect(box.locator("[data-testid^=compare-]")).toHaveCount(4);
  await expect(box).toContainText("طلاب الحلقة × أيامها");
  await expect(box).toContainText("حلقة ثالثة 2 من 4");
  await box.getByRole("button", { name: "هذا الشهر" }).click();
  await expect(card.getByRole("link")).toHaveText(["حلقة أولى", "حلقة ثانية باسمٍ أطول قليلاً"]);
  await expect(box).toContainText("الشهر الهجري الماضي");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

for (const [locale, title] of [["en", "Circle comparison"], ["ru", "Сравнение кружков"]]) {
  test(`مقارنة الحلقات بلغة ${locale} على 360px`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await open(page, "/admin", ["SUPER_ADMIN"], locale, { ...HOME, comparison: COMPARISON });
    await expect(page.getByRole("heading", { name: title })).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });
}

// ── راسل وليّه ──
const follow = (id: string, name: string, more: object) => ({ studentId: id, name, circleName: "حلقة تجريبية", code: "ABSENT_CONSECUTIVE", guardianPhone: "966500000001", hasGuardian: true, gender: "MALE", days: 4, call: [{ name: "وليّ تجريبي", relation: "الأب", phone: "0500000001" }], ...more });
const FOLLOW = {
  ...HOME, followUpTotal: 4,
  followUp: [follow("s1", "طالب تجريبي", {}), follow("s2", "طالبة تجريبية", { gender: "FEMALE", code: "NO_HIFZ_PROGRESS", days: 12 }), follow("s3", "طالب بلا رقم", { guardianPhone: null, call: [] }), follow("s4", "طالب بلا وليّ", { guardianPhone: null, hasGuardian: false })],
};

test("راسل وليّه: رسالةٌ جاهزة تُعدَّل ثم تُفتح في واتساب، ومن لا رقم له يظهر ذلك", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page, "/admin", ["SUPER_ADMIN"], "ar", FOLLOW);
  await page.getByRole("button", { name: "راسل وليّه", exact: true }).click({ timeout: 10_000 });
  const dialog = page.getByRole("dialog");
  const text = dialog.getByRole("textbox");
  await expect(text).toHaveValue(/ابنكم طالب تجريبي، غاب عن حلقة تجريبية من 4 أيام/);
  await expect(dialog).toContainText("لا تُرسل حتى تضغط");
  await text.fill("نصٌّ عدّلته");
  await expect(dialog.getByRole("link", { name: "افتح واتساب" })).toHaveAttribute("href", `https://wa.me/966500000001?text=${encodeURIComponent("نصٌّ عدّلته")}`);
  await dialog.getByRole("button", { name: "إلغاء" }).click();
  await page.getByRole("button", { name: "راسل وليّها" }).click();
  await expect(text).toHaveValue(/ابنتكم طالبة تجريبية .* ما أخذت حفظ جديد من 12 يوم/);
  await dialog.getByRole("button", { name: "إلغاء" }).click();
  await expect(page.getByText("لا رقم لوليّ الأمر")).toBeVisible();
  await expect(page.getByRole("link", { name: "أضف الرقم" })).toHaveAttribute("href", "/admin/students?student=s3");
  await expect(page.getByText("لا وليّ أمر مرتبط")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

for (const [locale, button] of [["en", "Message guardian"], ["ru", "Написать опекуну"]]) {
  test(`راسل وليّه بلغة ${locale}: الأزرار بلغة الواجهة والرسالة عربيّة`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await open(page, "/admin", ["SUPER_ADMIN"], locale, FOLLOW);
    await page.getByRole("button", { name: button }).first().click({ timeout: 10_000 });
    await expect(page.getByRole("dialog").getByRole("textbox")).toHaveValue(/^السلام عليكم/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });
}

// ── «طلبات تنتظرك» ──
const waiting = (requests: Partial<typeof HOME.kpis.requests>, rows: object[] = []) =>
  ({ ...HOME, kpis: { ...HOME.kpis, requests: { ...HOME.kpis.requests, ...requests } }, requests: rows });
const card = (page: Page) => page.getByTestId("kRequests").getByRole("link", { name: /طلبات تنتظرك/ });

test("نوعٌ واحدٌ ينتظر: البطاقة تفتح صفحته، والصفحة تعرض العدد نفسه", async ({ page }) => {
  const others = [
    { approvalId: "a1", kind: "ABSENCE_EXCUSE", name: "طالب تجريبي", date: "2026-12-20", reason: "سفر" },
    { approvalId: "a2", kind: "ATTENDANCE_UNLOCK", name: "حلقة تجريبية", date: "2026-12-21", reason: "نسيان" },
  ];
  await page.route("**/api/approvals", (r) => r.fulfill({ json: { transitions: [], graduations: [], others } }));
  await open(page, "/admin", ["SUPER_ADMIN"], "ar", waiting({ approvals: others.length }));
  await expect(card(page)).toContainText("2", { timeout: 10_000 });
  await card(page).click();
  await expect(page).toHaveURL(/\/admin\/approvals$/);
  await expect(page.getByTestId("approvals-other").getByRole("button", { name: "اعتماد" })).toHaveCount(others.length);
  await expect(page.getByText("لا اعتمادات معلّقة")).toHaveCount(0);

  const sent: string[] = [];
  await page.route("**/api/attendance/excuse/a1/decision", (r) => { sent.push(r.request().postData() ?? ""); return r.fulfill({ json: { status: "APPROVED" } }); });
  await page.getByTestId("approvals-other").getByRole("button", { name: "اعتماد" }).first().click();
  await expect.poll(() => sent.length).toBe(1);
  expect(JSON.parse(sent[0])).toMatchObject({ decision: "APPROVED" });
});

test("أنواعٌ متعدّدة: البطاقة تنزل إلى قائمتها، ولكلّ نوعٍ عدده ورابطه", async ({ page }) => {
  await open(page, "/admin", ["SUPER_ADMIN"], "ar", waiting({ applications: 2, deliveries: 1, gifts: 1 }));
  await expect(card(page)).toContainText("4", { timeout: 10_000 });
  await card(page).click();
  const box = page.locator("#requests");
  await expect(box).toBeInViewport();
  for (const [name, href] of [["قيد 2", "/admin/applications"], ["للتسليم 1", "/admin/market/orders"], ["ثمرات للاعتماد 1", "/admin/market"]])
    await expect(box.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
});

// ── «يحتاجك اليوم» ──
test("بطاقات اليوم: حضورٌ وحلقاتٌ لم ترفع وطلبات، وكلٌّ تفتح تفاصيلها", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const circle = { teacherName: "معلّم تجريبي", timeSlot: "ASR", programKey: null, total: 10, present: 8, mastered: 5, tarseekhPct: null, reviewFaces: 0, points: 0, uploadedAt: null };
  const circles = [
    { ...circle, id: "c1", name: "حلقة تجريبية 1", upload: "ok", overdue: false },
    { ...circle, id: "c2", name: "حلقة تجريبية 2", upload: "today", overdue: false },
    { ...circle, id: "c3", name: "حلقة تجريبية 3", upload: "today", overdue: true },
  ];
  await open(page, "/admin", ["SUPER_ADMIN"], "ar", { ...waiting({ applications: 2, approvals: 1 }), circles });
  const att = page.getByTestId("kAttendance"), missing = page.getByTestId("kNotUploaded"), requests = page.getByTestId("kRequests");
  await expect(att.getByRole("link")).toHaveAttribute("href", "/admin/attendance", { timeout: 10_000 });
  await expect(att).toContainText("86%");
  await expect(att).toContainText("24 من 28");
  // المتأخّرة أوّلاً، والتي رفعت لا تظهر، وكلّ حلقةٍ تفتح شاشتها.
  expect(await missing.getByRole("link").evaluateAll((a) => a.map((x) => x.getAttribute("href")))).toEqual(["#uploads", "/admin/unified?circle=c3", "/admin/unified?circle=c2"]);
  await expect(missing.getByRole("link").first()).toContainText("2");
  expect(await requests.getByRole("link").evaluateAll((a) => a.map((x) => x.getAttribute("href")))).toEqual(["#requests", "/admin/applications", "/admin/approvals"]);
  await expect(requests.getByRole("link").first()).toContainText("3");
  await missing.getByRole("link").first().click();
  await expect(page.getByTestId("upload-table")).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
});

// ── الجوال: شهرٌ كاملٌ وأسماءٌ طويلةٌ وهميّة ──
const MONTH = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 11, 10 + i)).toISOString().slice(0, 10));
const LONG_NAMES = [
  ["معلّم تجريبي ذو اسمٍ طويلٍ جدّاً للاختبار", "حلقة تجريبية باسمٍ طويلٍ جدّاً لا يتّسع له السطر"],
  ["معلّم تجريبي", "حلقةتجريبيةباسمٍمتّصلٍبلامسافاتٍأبداً"],
  ["معلّم ثانٍ", "حلقة قصيرة"],
];
const LONG_HOME = {
  ...HOME, monthDays: MONTH,
  uploads: LONG_NAMES.map(([teacherName, circleName], i) => ({
    ...HOME.uploads[0], circleId: `long-${i}`, teacherName, circleName,
    cells: MONTH.map((d) => cell(d, d === TODAY ? "today" : d > TODAY ? "none" : "ok")),
  })),
};

/** قياسٌ على ما يراه المستخدم: أين نصّ الاسم، وما الظاهر فوق عمود الأسماء، وأين اليوم الحاليّ. */
const measure = (page: Page) => page.getByTestId("upload-table").evaluate((root) => {
  const table = root.querySelector("table")!, box = table.parentElement!.getBoundingClientRect();
  const names = [...table.querySelectorAll<HTMLElement>("tr > th:first-child")];
  const col = names[0].getBoundingClientRect();
  const rtl = getComputedStyle(table).direction === "rtl";
  const edge = rtl ? col.left : col.right;
  const spill = names.filter((n) => {
    const r = document.createRange(); r.selectNodeContents(n);
    const own = n.getBoundingClientRect();
    return [...r.getClientRects()].some((t) => t.left < own.left - 0.5 || t.right > own.right + 0.5);
  }).length;
  // نقطةٌ كلّ ٤px داخل العمود: لا يعلوها ولا يظهر من ورائها أيُّ يوم.
  let through = 0;
  const all = table.getBoundingClientRect();
  for (let y = all.top + 1; y < all.bottom - 1; y += 1) for (let x = box.left + 1; x < box.right - 1; x += 4) {
    if (rtl ? x <= edge + 1 : x >= edge - 1) continue;
    if (!document.elementFromPoint(x, y)?.closest("tr > th:first-child")) through++;
  }
  const days = [...table.querySelectorAll<HTMLElement>("thead th")].slice(1, -1).map((d) => d.getBoundingClientRect());
  const cut = days.filter((d) => d.left < edge - 1 && d.right > edge + 1).length;
  const now = table.querySelector('[aria-current="date"]')!.getBoundingClientRect();
  const todayVisible = rtl ? now.left >= box.left - 1 && now.right <= edge + 1 : now.left >= edge - 1 && now.right <= box.right + 1;
  const opaque = names.every((n) => /^rgb\(/.test(getComputedStyle(n).backgroundColor));
  return { spill, through, cut, todayVisible, opaque, col: [Math.round(col.left), Math.round(col.width)], day: Math.round(days[0].left) };
});

for (const [width, locale] of [[360, "ar"], [390, "ar"], [360, "ru"]] as const) {
  test(`جدول الرفع على ${width}px (${locale}): الأسماء الطويلة لا تتداخل مع الأيّام`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page, "/admin", ["SUPER_ADMIN"], locale, LONG_HOME);
    const table = page.getByTestId("upload-table");
    await expect(table).toBeVisible({ timeout: 10_000 });
    await page.evaluate(() => document.fonts.ready);
    await table.locator("table").evaluate((el) => el.scrollIntoView({ block: "center" }));

    // اليوم بجانب الأسماء ثمّ الأقدم، بلا يومٍ قادم.
    const heads = await table.locator("thead th").allInnerTexts();
    expect(heads).toHaveLength(MONTH.filter((d) => d <= TODAY).length + 2);
    await expect(table.locator("thead th").nth(1)).toHaveAttribute("aria-current", "date");
    const start = await measure(page);
    expect(start).toMatchObject({ spill: 0, through: 0, cut: 0, todayVisible: true, opaque: true });

    // تُمرَّر الأيّام وحدها والأسماء في مكانها.
    await table.locator("table").evaluate((el) => { el.parentElement!.scrollLeft += getComputedStyle(el).direction === "rtl" ? -97 : 97; });
    await expect.poll(async () => (await measure(page)).day).not.toBe(start.day);
    expect(await measure(page)).toMatchObject({ spill: 0, through: 0, cut: 0, col: start.col });
  });
}

// ── تمت المتابعة ──
test("تمت المتابعة: يختفي وينقص العدد، والتراجع يعيده، ومن عاد تظهر متابعته السابقة", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const sent: string[] = [];
  let rows = [follow("s1", "طالب تجريبي", {}), follow("s2", "طالب آخر", { followed: { on: "2026-12-10", by: "مشرف تجريبي", note: "وعد بالحضور", same: true } })];
  await open(page, "/admin", ["SUPER_ADMIN"], "ar", FOLLOW);
  await page.route("**/api/admin/home", (r) => r.fulfill({ json: { ...HOME, followUp: rows, followUpTotal: rows.length } }));
  await page.route("**/api/admin/follow-ups**", (r) => {
    sent.push(`${r.request().method()} ${r.request().postData() ?? new URL(r.request().url()).search}`);
    rows = r.request().method() === "POST" ? rows.slice(1) : [follow("s1", "طالب تجريبي", {}), ...rows];
    return r.fulfill({ json: { id: "f1" } });
  });
  await page.reload();
  await expect(page.getByTestId("followed-before")).toContainText("ولم تنته المشكلة · بواسطة مشرف تجريبي", { timeout: 10_000 });
  await expect(page.getByTestId("followed-before")).toContainText("وعد بالحضور");
  const mine = page.getByRole("button", { name: "تمت المتابعة — طالب تجريبي" });
  await mine.click();
  await page.getByRole("dialog").getByRole("textbox").fill("اتّصلنا به");
  await page.getByRole("dialog").getByRole("button", { name: "حفظ" }).click();
  await expect(mine).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("تمت متابعة طالب تجريبي");
  await page.getByRole("button", { name: "تراجع" }).click();
  await expect(mine).toBeVisible();
  await expect(page.getByRole("button", { name: "تراجع" })).toHaveCount(0);
  expect(sent).toEqual(['POST {"studentId":"s1","note":"اتّصلنا به"}', "DELETE ?id=f1"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
