import { NextResponse, type NextRequest } from "next/server";
import { KID_COOKIE, kidMayOpen } from "@/lib/kid-cookie";

// وضع الطالب: المنع قبل الصفحات والواجهات كلّها، قائمها وما يُضاف. ومن لا كوكي له يمرّ كما كان.
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (!req.cookies.has(KID_COOKIE) || kidMayOpen(pathname)) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ key: "kidModeLocked" }, { status: 403 });
  return NextResponse.redirect(new URL("/kid", req.url));
}

// كلّ شيءٍ إلّا ملفّات الموقع الثابتة.
<<<<<<< HEAD
export const config = { matcher: ["/((?!_next/|fonts/|png/|icons/|brand/|mushaf/v4/|sw\\.js|muddakir-sw\\.js|app\\.webmanifest|manifest\\.webmanifest|offline\\.html|favicon\\.ico).*)"] };
=======
export const config = { matcher: ["/((?!_next/|fonts/|png/|brand/|mushaf/v4/|sw\\.js|muddakir-sw\\.js|app\\.webmanifest|offline\\.html|icon\\.svg|favicon\\.ico).*)"] };
>>>>>>> origin/main
