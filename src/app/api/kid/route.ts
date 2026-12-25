import { estimateKhatmDate, type KhatmResult } from "@/server/estimate-khatm";
import { errorResponse } from "@/server/http";
import { AuthenticationError, verr } from "@/server/errors";
import { clearKidCookie, closeKid, deviceLabel, exitKidMode, joinKid, kidCookie, kidSession, kidToken, openKid, requireKidOrAuth, touchKid, type KidKind } from "@/server/kid-mode";
import { kidWard, type KidWard } from "@/server/kid-ward";
import { getMyPage } from "@/server/me";

export const dynamic = "force-dynamic";

export interface KidScreenData {
  /** SELF: الطالب من حسابه. */
  mode: KidKind | "SELF";
  child: { studentId: string; name: string } | null;
  /** أبناء الجهاز، لمن فيه أكثر من ابن. */
  children: { studentId: string; name: string }[];
  wards: KidWard[];
  qaidah: boolean;
  khatm: KhatmResult | null;
}
const NO_STORE = { "Cache-Control": "private, no-store" };
/** ما انتهى تُمسح كوكيه، فلا يبقى المتصفّح محبوساً في جهازٍ مفصول. */
const failed = async (e: unknown) => {
  const res = await errorResponse(e);
  if (e instanceof AuthenticationError && e.key === "kidDeviceEnded") res.headers.append("Set-Cookie", clearKidCookie());
  return res;
};

// GET /api/kid — شاشة الطالب: من الجهاز، أو من حساب الطالب نفسه (requireAuth داخل requireKidOrAuth).
export async function GET(req: Request) {
  try {
    const token = kidToken(req);
    if (!token) {
      const actor = await requireKidOrAuth(req);
      const me = await getMyPage(actor.id);
      if (!me.student) throw verr("noStudentRecordLinked");
      return Response.json({ mode: "SELF", child: { studentId: me.student.id, name: me.name }, children: [], khatm: await estimateKhatmDate(me.student.id), ...(await kidWard(actor.id)) } satisfies KidScreenData, { headers: NO_STORE });
    }
    const s = await kidSession(token);
    await touchKid(s);
    const data: KidScreenData = {
      mode: s.device.kind as KidKind,
      child: s.active && { studentId: s.active.studentId, name: s.active.name },
      children: s.children.length > 1 ? s.children.map(({ studentId, name }) => ({ studentId, name })) : [],
      khatm: s.active && (await estimateKhatmDate(s.active.studentId)),
      ...(s.active ? await kidWard(s.active.userId) : { wards: [], qaidah: false }),
    };
    return Response.json(data, { headers: { ...NO_STORE, "Set-Cookie": kidCookie(token) } });
  } catch (e) {
    return failed(e);
  }
}

// POST /api/kid — { action: "join", link } | { action: "open", studentId, code } | { action: "close" } | { action: "exit", code }.
export async function POST(req: Request) {
  try {
    const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const token = kidToken(req);
    if (b.action === "join") {
      const mine = await joinKid(b.link, token, deviceLabel(req));
      return Response.json({ ok: true }, { headers: { "Set-Cookie": kidCookie(mine) } });
    }
    if (!token) throw verr("kidDeviceEnded");
    if (b.action === "open") await openKid(token, b);
    else if (b.action === "close") await closeKid(token);
    else if (b.action === "exit") return Response.json({ session: await exitKidMode(token, b.code) }, { headers: { ...NO_STORE, "Set-Cookie": clearKidCookie() } });
    else throw verr("displayUnknownAction");
    return Response.json({ ok: true });
  } catch (e) {
    return failed(e);
  }
}
