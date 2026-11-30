import { type NextRequest, NextResponse } from "next/server";

import { resolvePhoneInvite } from "@/server/event-consent";

// GET /invite/{token}
// يحلّ رابط الدعوة بالجوال: ينشئ الحساب إن لم يكن موجودًا، ويعيد توجيهًا للرابط السحريّ.
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const origin = req.nextUrl.origin;
  try {
    const { actionLink } = await resolvePhoneInvite(token, origin);
    return NextResponse.redirect(actionLink, 302);
  } catch {
    return NextResponse.redirect(`${origin}/guardian/events?err=invite_invalid`, 302);
  }
}
