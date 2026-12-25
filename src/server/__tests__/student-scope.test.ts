import { ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as missingTracks, POST as assignMissing } from "@/app/api/circles/[id]/auto-assign-missing-tracks/route";
import { GET as khatm } from "@/app/api/khatm/route";
import { GET as qaidahPosition } from "@/app/api/students/[id]/qaidah-session/route";
import { GET as trackSuggestion } from "@/app/api/students/[id]/track-suggestion/route";
import { GET as unifiedPanel } from "@/app/api/students/[id]/unified-panel/route";
import { makkahDayDate } from "@/lib/makkah-day";
import { assertCanViewCertificate } from "../certificate-verify";
import { AuthorizationError } from "../errors";
import { mintJwt } from "../testing/auth";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

// المعلّم لا يقرأ إلا طلاب حلقته: كلُّ مسارٍ يأخذ معرّف طالبٍ أو حلقةٍ يردّ غيره بـ٤٠٣.

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

type Route = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
const khatmEstimate: Route = async (req, ctx) => khatm(new Request(`http://x/api/khatm?ids=${(await ctx.params).id}`, { headers: req.headers }));
let seq = 0;
async function actor(roles: Role[]) {
  const authId = `authsub-scope-${++seq}`;
  return { user: await createUser(prisma, { roles, authId, isActive: true }), jwt: await mintJwt(authId) };
}
const status = async (route: Route, id: string, jwt: string, query = "", method = "GET") =>
  (await route(new Request(`http://x/api${query}`, { method, headers: { authorization: `Bearer ${jwt}` } }), { params: Promise.resolve({ id }) })).status;

async function scaffold(key: ProgramKey = ProgramKey.MARAQI) {
  const program = await createProgram(prisma, key);
  const [circle, otherCircle] = [await createCircle(prisma, program.id), await createCircle(prisma, program.id)];
  const [own, other] = [await actor([Role.TEACHER]), await actor([Role.TEACHER])];
  await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: own.user.id } });
  await prisma.circleTeacher.create({ data: { circleId: otherCircle.id, teacherId: other.user.id } });
  const { student, user } = await createStudent(prisma);
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: circle.id, programId: program.id } });
  return { circle, student, user, own, other, manager: await actor([Role.CIRCLE_MANAGER]) };
}

const STUDENT_ROUTES: [string, Route, string][] = [
  ["unified-panel", unifiedPanel, "?date=2026-05-10&program=MARAQI"], ["khatm-estimate", khatmEstimate, ""], ["track-suggestion", trackSuggestion, ""],
];

describe("مسارات الطالب", () => {
  it.each(STUDENT_ROUTES)("%s: معلّم غيره وطالبٌ آخر 403، ومعلّمه والمدير 200", async (_n, route, query) => {
    const s = await scaffold();
    const stranger = await actor([Role.STUDENT]);
    expect(await status(route, s.student.id, s.other.jwt, query)).toBe(403);
    expect(await status(route, s.student.id, stranger.jwt, query)).toBe(403);
    expect(await status(route, s.student.id, s.own.jwt, query)).toBe(200);
    expect(await status(route, s.student.id, s.manager.jwt, query)).toBe(200);
  });

  it("qaidah-session: معلّم غيره 403، ومعلّمه 200", async () => {
    const s = await scaffold(ProgramKey.QAIDAH_MADANIYYAH);
    expect(await status(qaidahPosition, s.student.id, s.other.jwt)).toBe(403);
    expect(await status(qaidahPosition, s.student.id, s.own.jwt)).toBe(200);
  });

  it("من انتهى تعليمه للحلقة لا يقرأ طلابها بعدها", async () => {
    const s = await scaffold();
    await prisma.circleTeacher.updateMany({ where: { teacherId: s.own.user.id }, data: { endedAt: new Date() } });
    for (const [, route, query] of STUDENT_ROUTES) expect(await status(route, s.student.id, s.own.jwt, query)).toBe(403);
  });

  it("البديل الموكَّل اليوم يقرأ طلاب الحلقة، وبعد إلغاء توكيله 403", async () => {
    const s = await scaffold();
    const today = makkahDayDate(new Date());
    const day = new Date(`${today}T00:00:00Z`);
    const { id } = await prisma.circleSubstitute.create({ data: { circleId: s.circle.id, teacherId: s.own.user.id, substituteId: s.other.user.id, startsOn: day, endsOn: day, createdBy: s.manager.user.id } });
    const routes = STUDENT_ROUTES.map(([, route, query]) => [route, query.replace("2026-05-10", today)] as const);
    for (const [route, query] of routes) expect(await status(route, s.student.id, s.other.jwt, query)).toBe(200);
    await prisma.circleSubstitute.update({ where: { id }, data: { cancelledAt: new Date() } });
    for (const [route, query] of routes) expect(await status(route, s.student.id, s.other.jwt, query)).toBe(403);
  });

  it("تاريخ الختمة: الوليّ لابنه وحده — ولو كان معلّماً في حلقةٍ أخرى", async () => {
    const s = await scaffold();
    const guardian = await actor([Role.GUARDIAN]);
    expect(await status(khatmEstimate, s.student.id, guardian.jwt)).toBe(403);
    await prisma.guardianLink.createMany({ data: [guardian.user.id, s.other.user.id].map((guardianId) => ({ guardianId, studentId: s.student.id })) });
    expect(await status(khatmEstimate, s.student.id, guardian.jwt)).toBe(200);
    expect(await status(khatmEstimate, s.student.id, s.other.jwt)).toBe(200);
  });
});

describe("مسارات الحلقة والشهادة", () => {
  it("طلابٌ بلا مسار: معلّم حلقةٍ أخرى وطالبٌ 403 قراءةً وتعييناً", async () => {
    const s = await scaffold();
    const stranger = await actor([Role.STUDENT]);
    for (const jwt of [s.other.jwt, stranger.jwt]) {
      expect(await status(missingTracks, s.circle.id, jwt)).toBe(403);
      expect(await status(assignMissing, s.circle.id, jwt, "", "POST")).toBe(403);
    }
    expect(await status(missingTracks, s.circle.id, s.own.jwt)).toBe(200);
  });

  it("الشهادة: معلّم الطالب يراها، ومعلّم غيره لا", async () => {
    const s = await scaffold();
    const { id } = await prisma.certificate.create({ data: { studentId: s.student.id, template: "KHATM", verifyToken: "scope-token" } });
    await expect(assertCanViewCertificate(s.own.user.id, [Role.TEACHER], id, prisma)).resolves.toBeUndefined();
    await expect(assertCanViewCertificate(s.other.user.id, [Role.TEACHER], id, prisma)).rejects.toBeInstanceOf(AuthorizationError);
  });
});
