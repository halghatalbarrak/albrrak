/**
 * خدمة دخولٍ وهميّة للاختبار (بدل Supabase): تحفظ الحسابات وكلمات السرّ في الذاكرة، وتوقّع رمزاً حقيقيّاً.
 * فيُختبر الطريق كلّه — رابط ← كلمة سرّ ← دخول ← صفحته — على الخادم والقاعدة الفعليّين بلا شبكة.
 */
import { createServer, type Server } from "node:http";
import { SignJWT } from "jose";

const SECRET = new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET ?? "placeholder-for-e2e");
const users = new Map<string, { email: string; password?: string }>();
const refresh = new Map<string, string>(); // رمز التجديد ⟵ صاحبه، ولمرّةٍ واحدة كما في الخدمة الفعليّة
let n = 0;

export const mint = (sub: string): Promise<string> =>
  new SignJWT({ role: "authenticated" }).setProtectedHeader({ alg: "HS256" }).setSubject(sub).setIssuedAt().setExpirationTime("1h").sign(SECRET);

export async function startFakeAuth(): Promise<Server> {
  const server = createServer(async (req, res) => {
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "OPTIONS") return reply(200, {});
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = (raw ? JSON.parse(raw) : {}) as { email?: string; password?: string; refresh_token?: string };
    const path = new URL(req.url!, "http://x").pathname.replace("/auth/v1/", "");
    const byEmail = () => [...users].find(([, u]) => u.email === body.email);

    if (path === "admin/users" && req.method === "POST") {
      if (byEmail()) return reply(422, { error_code: "email_exists" });
      const id = `journey-${Date.now()}-${++n}`;
      users.set(id, { email: body.email! });
      return reply(200, { id });
    }
    if (path.startsWith("admin/users/") && req.method === "PUT") {
      const user = users.get(path.split("/")[2]);
      if (!user) return reply(404, {});
      Object.assign(user, body.email && { email: body.email }, body.password && { password: body.password });
      return reply(200, {});
    }
    if (path === "token") {
      const signIn = async (id: string) => {
        const next = `r-${++n}`;
        refresh.set(next, id);
        return reply(200, { access_token: await mint(id), refresh_token: next, token_type: "bearer", expires_in: 3600, user: { id, email: users.get(id)?.email, aud: "authenticated", role: "authenticated" } });
      };
      if (body.refresh_token) {
        const owner = refresh.get(body.refresh_token);
        refresh.delete(body.refresh_token);
        return owner ? signIn(owner) : reply(400, { error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" });
      }
      const hit = byEmail();
      if (!hit || !hit[1].password || hit[1].password !== body.password) return reply(400, { error_code: "invalid_credentials", msg: "Invalid login credentials" });
      return signIn(hit[0]);
    }
    return reply(404, {});
  });
  await new Promise<void>((ok) => server.listen(Number(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://localhost:54321").port), ok));
  return server;
}
