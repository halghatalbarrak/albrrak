/** E2E — القائمة الجانبيّة على الجوّال: تتحرّك كلّها، وآخر بندٍ فيها يُبلَغ لكلّ دور. كلّ الطلبات مُزوَّرة. */
import { expect, test } from "@playwright/test";

const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", email: "t@t.t", role: "authenticated" } });
const WHO: [string, string[], string[]][] = [
  ["المشرف العام", ["SUPER_ADMIN", "TECH_ADMIN", "GUARDIAN", "DONOR"], []],
  ["مدير الحلقات", ["CIRCLE_MANAGER"], []],
  ["المعلم", ["TEACHER"], []],
  ["مدير مُدَّكِر", [], ["MANAGER"]],
  ["مشرف مُدَّكِر", [], ["SUPERVISOR"]],
  ["ولي الأمر", ["GUARDIAN"], []],
  ["الطالب", ["STUDENT"], []],
  ["المانح", ["DONOR"], []],
  ["البائع", ["SELLER"], []],
];

for (const [name, roles, muddakirStaff] of WHO)
  for (const locale of name === "المشرف العام" ? ["ar", "ru"] : ["ar"])
    test(`قائمة ${name} (${locale}) على 360×600`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 600 });
      await page.context().addCookies([{ name: "albrrak.locale", value: locale, domain: "localhost", path: "/" }]);
      await page.addInitScript((session) => {
        const orig = Storage.prototype.getItem;
        const all = JSON.stringify(Object.fromEntries(["operate", "follow", "motivate", "muddakirAdmin", "muddakir", "family", "bidder", "market", "donors", "adminSettings"].map((k) => [k, true])));
        Storage.prototype.getItem = function (key: string) {
          if (key === "albrrak.nav.open") return all; // كلّ الأقسام مفتوحة: أطول ما تكون
          return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key);
        };
      }, SESSION);
      await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
      await page.route("**/api/**", (r) => r.fulfill({ status: 500, json: {} }));
      await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name, roles, muddakirStaff, student: roles.includes("STUDENT") ? { id: "s", state: "IN_MARAQI" } : null } }));
      await page.goto("/messages");

      const menu = page.locator(".appshell-aside"), links = menu.locator("nav a");
      await expect(links.first()).toBeAttached({ timeout: 10_000 });
      await page.locator(".appshell-menubtn").click();
      await expect(menu).toBeInViewport({ ratio: 1 });
      const box = (await menu.boundingBox())!;
      if (locale === "ar") expect(Math.round(box.x + box.width)).toBe(360); else expect(Math.round(box.x)).toBe(0);

      // الاسم واللغة والوضع الليليّ في سطرٍ واحدٍ تحت الشعار، والرأس صغير.
      const account = menu.locator(".appshell-account");
      await expect(account).toContainText(name);
      expect((await account.boundingBox())!.height).toBeLessThan(50);
      expect((await links.first().boundingBox())!.y).toBeLessThan(140);

      // لا جزء ثابت: القائمة كلّها تمرّ، والخروج بعد آخر بند.
      expect(await menu.evaluate((el) => [...el.querySelectorAll("*")].filter((x) => ["fixed", "sticky"].includes(getComputedStyle(x).position) || (x.scrollHeight > x.clientHeight + 1 && ["auto", "scroll"].includes(getComputedStyle(x).overflowY))).length)).toBe(0);
      const last = links.last(), out = menu.locator("button").last();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport({ ratio: 1 });
      await last.click({ trial: true });
      await out.scrollIntoViewIfNeeded();
      await out.click({ trial: true });
      expect((await out.boundingBox())!.y).toBeGreaterThan((await last.boundingBox())!.y);
    });
