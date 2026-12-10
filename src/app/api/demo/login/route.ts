import { NextResponse, type NextRequest } from "next/server";

import { isDemoMode } from "@/lib/demo-mode";

const ROLES = [
  { id: "SUPER_ADMIN",         label: "أدمن",             color: "#7C3AED" },
  { id: "CIRCLE_MANAGER",      label: "مشرف عام",         color: "#0369A1" },
  { id: "TEACHER",             label: "معلّم",            color: "#0F766E" },
  { id: "MUDDAKIR_MANAGER",    label: "مدير مُدّكِر",     color: "#B45309" },
  { id: "MUDDAKIR_SUPERVISOR", label: "مشرف مُدّكِر",     color: "#92400E" },
  { id: "GUARDIAN",            label: "وليّ أمر",         color: "#166534" },
  { id: "STUDENT",             label: "طالب ١٣+",         color: "#1D4ED8" },
  { id: "NAMELESS",            label: "طالب بلا اسم",     color: "#6B7280" },
] as const;

export async function GET() {
  if (!isDemoMode()) return NextResponse.json({ error: "not in demo mode" }, { status: 403 });
  return NextResponse.json({ roles: ROLES });
}

export async function POST(req: NextRequest) {
  if (!isDemoMode()) return NextResponse.json({ error: "not in demo mode" }, { status: 403 });

  const body = (await req.json()) as { role?: string };
  const role = body.role;
  if (!role || !ROLES.some((r) => r.id === role)) {
    return NextResponse.json({ error: "invalid role" }, { status: 400 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set("demo-role", role, {
    path: "/",
    maxAge: 60 * 60 * 24,
    sameSite: "lax",
    httpOnly: false,
  });
  return res;
}

export async function DELETE() {
  if (!isDemoMode()) return NextResponse.json({ error: "not in demo mode" }, { status: 403 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set("demo-role", "", { path: "/", maxAge: 0 });
  return res;
}
