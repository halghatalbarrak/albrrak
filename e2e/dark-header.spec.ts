/** الشريط العلويّ مقروءٌ في الوضعين: تباين كلّ نصٍّ فيه مع خلفيّته ٤٫٥ فأكثر. */
import { expect, test } from "@playwright/test";

const SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer", user: { id: "u1", role: "authenticated" },
});

for (const theme of ["dark", "light"]) for (const width of [390, 1280]) {
  test(`الشريط العلويّ مقروء — ${theme} على ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(([session, t]) => {
      const orig = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
        return key === "albrrak.theme" ? t : orig.call(this, key);
      };
    }, [SESSION, theme]);
    await page.route("**/api/me", (r) => r.fulfill({ json: { id: "u1", name: "مدير تجريبي", roles: ["SUPER_ADMIN"], muddakirStaff: ["MANAGER"], isMuddakirHafiz: false } }));
    await page.route("**/api/muddakir", (r) => r.fulfill({ json: { canManage: true, hafiz: [], supervisors: [], enrollable: [] } }));
    await page.goto("/admin/muddakir");
    await expect(page.locator(".appshell-header h1")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);

    const low = await page.locator(".appshell-header").evaluate((header) => {
      type C = [number, number, number, number];
      const parse = (s: string): C => { const [r, g, b, a = 1] = s.match(/[\d.]+/g)!.map(Number); return [r, g, b, a]; };
      const over = (top: C, under: C): C => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as C;
      const lum = (c: C) => [0.2126, 0.7152, 0.0722].reduce((sum, w, i) => { const v = c[i] / 255; return sum + w * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0);
      const page = parse(getComputedStyle(header.closest(".appshell")!).backgroundColor);
      const backdrop = (el: Element): C => {
        const own = parse(getComputedStyle(el).backgroundColor);
        return own[3] === 1 ? own : over(own, el === header ? page : backdrop(el.parentElement!));
      };
      return [...header.querySelectorAll("*")]
        .filter((el) => el.getClientRects().length && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
        .map((el) => {
          const [a, b] = [lum(parse(getComputedStyle(el).color)), lum(backdrop(el))].sort((x, y) => y - x);
          return { text: el.textContent!.trim(), ratio: Math.round(((a + 0.05) / (b + 0.05)) * 10) / 10 };
        })
        .filter((x) => x.ratio < 4.5);
    });
    expect(low).toEqual([]);
  });
}
