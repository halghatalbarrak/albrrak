import { type NextRequest, NextResponse } from "next/server";

import { isDemoMode, getDemoRole } from "@/lib/demo-mode";
import { getDemoMePage } from "@/lib/fixtures/repo";

export async function GET(req: NextRequest) {
  if (!isDemoMode()) return NextResponse.json({ error: "not in demo mode" }, { status: 403 });
  const role = getDemoRole(req) ?? "SUPER_ADMIN";
  return NextResponse.json(getDemoMePage(role));
}
