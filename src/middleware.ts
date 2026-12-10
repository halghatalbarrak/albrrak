import { NextResponse, type NextRequest } from "next/server";

// الحارس في وضع التجربة:
// - يحوّل أي مسار محمي إلى /demo/login إن لم يكن الدور محدّدًا في كوكي demo-role.
// - لا يمسّ أيّ طلب خارج وضع التجربة.

function isDemoEnv() {
  if (process.env.VERCEL_ENV === "production") return false;
  if (process.env.DEMO_MODE !== "1") return false;
  const branch =
    process.env.VERCEL_GIT_COMMIT_REF ?? process.env.BRANCH ?? "";
  return branch.startsWith("demo/");
}

const OPEN_PREFIXES = [
  "/demo",
  "/api/demo/",
  "/_next/",
  "/brand/",
  "/png/",
  "/icon",
  "/app.webmanifest",
  "/sw.js",
];

export function middleware(req: NextRequest) {
  if (!isDemoEnv()) return;

  const { pathname } = req.nextUrl;
  if (OPEN_PREFIXES.some((p) => pathname.startsWith(p))) return;

  const demoRole = req.cookies.get("demo-role")?.value;
  if (!demoRole) {
    return NextResponse.redirect(new URL("/demo/login", req.url));
  }
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico).*)"],
};
