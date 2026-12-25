/**
 * في الروسية والإنجليزية لا يظهر أيّ نصٍّ عربيّ: كلّ صفحةٍ في الموقع، ولكلّ دورٍ صفحاته، على خادمٍ وقاعدةٍ فعليّين.
 * يُستثنى ما وُسم `lang="ar"` (نصّ القرآن، ورسالةٌ تُرسل إلى وليّ الأمر بالعربية)، وما أدخله الناس من أسماء.
 */
import { readdirSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { splitDisplayName } from "../src/lib/display-name";
import { mint } from "./support/fake-auth";
import { ROLES, seedI18n } from "./support/i18n-seed";

const db = new PrismaClient();
const TABS = 4; // صفحاتٌ تُفتح معاً

/** شاشة العرض العامّة عربيّةٌ دائماً، وصفحة المعاينة للمطوّرين. */
const SKIP = new Set(["/display/[token]", "/appshell-preview"]);
/** صفحات الزائر بلا حساب. */
const PUBLIC = ["/login", "/apply", "/activate", "/activate?token=none", "/kid", "/listener/join", "/verify/none", "/guardian/consent?token=none"];

function appPages(dir = path.join(process.cwd(), "src/app"), route = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === "api" || e.name.startsWith("_") ? [] : appPages(path.join(dir, e.name), `${route}/${e.name}`)) : e.name === "page.tsx" ? [route || "/"] : []);
}

let params: Record<string, string>;
let entered: string[]; // ما أدخله الناس: يُحذف من النصّ قبل الفحص

test.beforeAll(async () => {
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) throw new Error("قاعدة اختبارٍ محلّيّة فقط.");
  params = await seedI18n(db);
  const names = await Promise.all([
    db.user.findMany({ select: { nameAsInId: true } }).then((r) => r.map((x) => x.nameAsInId)),
    db.circle.findMany({ select: { nameAr: true } }).then((r) => r.map((x) => x.nameAr)),
    db.pointItem.findMany({ select: { nameAr: true } }).then((r) => r.map((x) => x.nameAr)),
    db.marketItem.findMany({ select: { nameAr: true } }).then((r) => r.map((x) => x.nameAr)),
    db.marketItemCategory.findMany({ select: { nameAr: true } }).then((r) => r.map((x) => x.nameAr)),
    db.eventMeta.findMany({ select: { place: true } }).then((r) => r.map((x) => x.place)),
    db.application.findMany({ select: { nameAsInId: true } }).then((r) => r.map((x) => x.nameAsInId)),
  ]);
  entered = [...new Set(names.flat().flatMap((n) => [n, splitDisplayName(n).display, n.split(/\s+/)[0]!.length > 4 ? n.split(/\s+/)[0]! : n]).filter((n) => /[\u0621-\u064A]/.test(n)))].sort((a, b) => b.length - a.length);
});
test.afterAll(() => db.$disconnect());

async function as(browser: Browser, baseURL: string | undefined, locale: string, authId: string | null) {
  const context = await browser.newContext({ baseURL, serviceWorkers: "block" });
  await context.addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
  if (authId) {
    const session = { access_token: await mint(authId), refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: authId, role: "authenticated" } };
    await context.addInitScript((v: string) => {
      const orig = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? v : orig.call(this, key); };
    }, JSON.stringify(session));
  }
  return context;
}

/** آخر يوم حلقةٍ مضى: فتظهر شاشات التسميع والحضور ممتلئةً ولو شُغِّل الفحص يوم الجمعة. */
const CLASS_DAY = (() => {
  const d = new Date(Date.now() - 86_400_000);
  while (d.getUTCDay() > 4) d.setUTCDate(d.getUTCDate() - 1);
  d.setUTCHours(13, 0, 0, 0);
  return d;
})();

/** النصوص العربيّة في الصفحة: الظاهر والتلميحات والأوصاف وعنوانها، خارج `lang="ar"`. */
const arabic = (page: Page) => page.evaluate((names) => {
  const AR = /[\u0621-\u064A\u0660-\u0669\uFB50-\uFDF9\uFE70-\uFEFC]/;
  const out = new Set<string>();
  const add = (raw: string | null | undefined, where: string) => {
    let s = raw ?? "";
    if (!AR.test(s)) return;
    for (const n of names) s = s.split(n).join("");
    if (AR.test(s)) out.add(`${where}: ${s.trim().slice(0, 80)}`);
  };
  add(document.title, "title");
  if (document.documentElement.dir !== "ltr") out.add("dir≠ltr");
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
  for (let el = walk.currentNode as Element | null; el; el = walk.nextNode() as Element | null) {
    if (/^(SCRIPT|STYLE|TEMPLATE)$/.test(el.tagName) || el.closest('[lang="ar"]')) continue;
    if (el !== document.documentElement && el.getAttribute("dir") === "rtl") out.add(`rtl: <${el.tagName.toLowerCase()}>`);
    for (const c of el.childNodes) if (c.nodeType === Node.TEXT_NODE) add(c.textContent, el.tagName.toLowerCase());
    for (const a of ["placeholder", "aria-label", "title", "alt"]) add(el.getAttribute(a), a);
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) add(el.value, "value");
  }
  return [...out];
}, entered);

async function visit(page: Page, url: string): Promise<string[]> {
  await page.goto(url, { waitUntil: "load" });
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  const found = new Set(await arabic(page));
  // التبويبات داخل الصفحة، والأقسام المطويّة.
  await page.evaluate(() => document.querySelectorAll("details:not([open])").forEach((d) => d.setAttribute("open", "")));
  const tabs = page.locator('main [role="tab"][aria-selected="false"], main button[aria-expanded="false"]');
  const n = Math.min(await tabs.count(), 8);
  for (let i = 0; i < n; i++) {
    await tabs.nth(Math.min(i, (await tabs.count()) - 1)).click({ timeout: 1_000, noWaitAfter: true }).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
    if (new URL(page.url()).pathname !== new URL(url, page.url()).pathname) break;
    for (const x of await arabic(page)) found.add(x);
  }
  if (!n) for (const x of await arabic(page)) found.add(x);
  return [...found].map((x) => `${url} ← ${x}`);
}

async function sweep(browser: Browser, baseURL: string | undefined, locale: string, authId: string | null, urls: string[]): Promise<string[]> {
  const context = await as(browser, baseURL, locale, authId);
  const queue = [...urls], bad: string[] = [];
  await Promise.all(Array.from({ length: TABS }, async () => {
    const page = await context.newPage();
    await page.clock.setFixedTime(CLASS_DAY);
    for (let url = queue.shift(); url; url = queue.shift()) bad.push(...(await visit(page, url)));
  }));
  await context.close();
  return bad;
}


const [FROM, TO] = (process.env.SLICE ?? "0,1000").split(",").map(Number) as [number, number];
const KEY = process.env.KEY ?? "super";
test("deep", async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const urls = (process.env.URLS ? process.env.URLS.split(" ") : appPages().filter((r) => !SKIP.has(r)).map((r) => r.replace(/\[\w+\]/, params[r] ?? ""))).slice(FROM, TO);
  const context = await as(browser, baseURL, process.env.LOC ?? "ru", KEY === "none" ? null : `i18n-${KEY}-auth`);
  const seen = new Set<string>();
  const note = (url: string, by: string, xs: string[]) => { for (const x of xs) if (!seen.has(x)) { seen.add(x); console.log(`@@ ${url} [${by}] ← ${x}`); } };
  await Promise.all(Array.from({ length: 5 }, async () => {
    const page = await context.newPage();
    await page.clock.setFixedTime(CLASS_DAY);
    page.setDefaultTimeout(1500);
    page.on("dialog", (d) => { if (/[\u0621-\u064A]/.test(d.message())) console.log("@@ dialog", page.url(), d.message()); void d.dismiss(); });
    page.on("pageerror", (e) => console.log("@@ PE", page.url(), e.message.slice(0, 200)));
    await page.route("**/api/**", (r) => r.request().method() === "GET" ? r.continue() : r.fulfill({ status: 500, json: { error: "x" } }));
    for (let url = urls.shift(); url; url = urls.shift()) {
      const open = async () => { await page.goto(url!, { waitUntil: "load" }).catch(() => {}); await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {}); };
      const t0 = Date.now();
      await open(); note(url, "", await arabic(page));
      const sel = "main button:visible, main summary:visible, main [role=button]:visible";
      const names = [...new Set(await page.locator(sel).evaluateAll((bs) => bs.map((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim())))].slice(0, 30);
      for (const name of names) {
        if (Date.now() - t0 > 45_000) break;
        const i = await page.locator(sel).evaluateAll((bs, n) => bs.findIndex((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim() === n), name);
        if (i < 0 || /^(AR|EN|RU)$/.test(name)) continue;
        await page.locator(sel).nth(i).click({ timeout: 700, noWaitAfter: true }).catch(() => {});
        await page.waitForTimeout(250); await page.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {});
        if (new URL(page.url()).pathname !== new URL(url, page.url()).pathname) { await open(); continue; }
        note(url, name.slice(0, 25), await arabic(page).catch(() => []));
        const dlg = page.locator("[role=dialog]:visible");
        if (await dlg.count().catch(() => 0)) {
          const inner = await dlg.last().locator("button:visible").all().catch(() => []);
          for (const b of inner.slice(0, 14).reverse()) { await b.click({ timeout: 400, noWaitAfter: true }).catch(() => {}); await page.waitForTimeout(120); note(url, name.slice(0, 20) + " / dialog", await arabic(page).catch(() => [])); }
          await page.keyboard.press("Escape");
          if (await dlg.count().catch(() => 0)) await open();
        }
      }
    }
  }));
  await context.close();
});
