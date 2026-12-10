import { type NextRequest, NextResponse } from "next/server";

import { isDemoMode } from "@/lib/demo-mode";
import { getDemoStudentsResponse } from "@/lib/fixtures/repo";

export async function GET(_req: NextRequest) {
  if (!isDemoMode()) return NextResponse.json({ error: "not in demo mode" }, { status: 403 });
  return NextResponse.json({ students: getDemoStudentsResponse() });
}
