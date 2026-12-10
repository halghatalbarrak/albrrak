import { type NextRequest, NextResponse } from "next/server";

import { isDemoMode } from "@/lib/demo-mode";
import { getDemoAdminCirclesResponse } from "@/lib/fixtures/repo";

export async function GET(_req: NextRequest) {
  if (!isDemoMode()) return NextResponse.json({ error: "not in demo mode" }, { status: 403 });
  return NextResponse.json(getDemoAdminCirclesResponse());
}

// الكتابات في وضع التجربة تُرجع 200 وهمياً بلا تخزين.
export async function POST(_req: NextRequest) {
  if (!isDemoMode()) return NextResponse.json({ error: "not in demo mode" }, { status: 403 });
  return NextResponse.json({ id: "demo-new-circle", demo: true }, { status: 201 });
}
