import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, middleware } from "../../middleware";

const ask = (path: string, kid: boolean) => middleware(new NextRequest(`http://localhost${path}`, kid ? { headers: { cookie: "albrrak.kid=x" } } : {}));

describe("حبس المتصفّح في وضع الطالب", () => {
  it("كلّ صفحةٍ تعود إلى شاشته، وكلّ واجهةٍ مردودة", () => {
    for (const p of ["/", "/guardian", "/admin", "/me", "/login", "/kidding", "/kid/x"]) expect(ask(p, true).headers.get("location"), p).toBe("http://localhost/kid");
    for (const p of ["/api/guardian/children", "/api/me", "/api/guardian/kid", "/api/activate", "/api/kid/x"]) expect(ask(p, true).status, p).toBe(403);
  });
  it("شاشته وواجهاتها تعمل، ومن ليس في الوضع لا يتغيّر عليه شيء", () => {
    for (const p of ["/kid", "/api/kid", "/api/mushaf/marks", "/api/mushaf/fonts"]) expect(ask(p, true).headers.get("x-middleware-next"), p).toBe("1");
    for (const p of ["/guardian", "/api/me", "/login"]) expect(ask(p, false).headers.get("x-middleware-next"), p).toBe("1");
  });
  it("المستثنى ملفّاتٌ ثابتة وحدها", () => {
    const seen = new RegExp(`^${config.matcher[0]}$`);
    for (const p of ["/guardian", "/api/me", "/mushaf/12", "/mushaf"]) expect(seen.test(p), p).toBe(true);
    for (const p of ["/_next/static/a.js", "/mushaf/v4/p001.json", "/sw.js"]) expect(seen.test(p), p).toBe(false);
  });
});
