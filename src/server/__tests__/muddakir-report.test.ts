import { MuddakirFaceState, MuddakirStaffRole, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET } from "@/app/api/muddakir/hafiz/[id]/report/route";
import { ingestEvents } from "../muddakir-events";
import { ensureMuddakirProfile } from "../muddakir-profile";
import { getHafizReport } from "../muddakir-report";
import { mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser, seedHizbBoundaries, seedMushafFaces } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const NOW = new Date("2026-06-10T09:00:00Z");
const day = (d: string) => new Date(`2026-06-${d}T00:00:00Z`);
let seq = 0;

async function hafiz() {
  const program = await createProgram(prisma, ProgramKey.MUDDAKIR);
  await prisma.setting.create({ data: { programId: program.id, key: "stageJuzCount", value: 5 } });
  await Promise.all([seedMushafFaces(prisma), seedHizbBoundaries(prisma)]);
  const { user, student } = await createStudent(prisma);
  await ensureMuddakirProfile(prisma, student.id);
  await prisma.enrollment.create({ data: { studentId: student.id, programId: program.id, startedAt: new Date("2026-06-05T09:00:00Z") } });
  return { user, id: student.id };
}

describe("تقرير الحافظ من التحاقه إلى اليوم", () => {
  it("أيّامه وأوجهه وسرده؛ وما قبل التحاقه «محفوظ سابق» بلا تاريخٍ مخترع", async () => {
    const h = await hafiz();
    await ingestEvents({ actorUserId: h.user.id, events: [{ clientEventId: "a", type: "DAY_COMPLETE", occurredAt: "2026-06-06T09:00:00.000Z" }] }, prisma, NOW);
    const face = (page: number, firstMemorizedOn: Date | null, state: MuddakirFaceState = "IN_REVIEW") => ({ studentId: h.id, page, state, firstMemorizedOn });
    await prisma.muddakirFace.createMany({ data: [face(1, null), face(2, null), face(3, day("01")), face(10, day("06"), "IN_RIBAT"), face(11, day("06"), "IN_RIBAT"), face(12, null, "NEW")] });
    const examiner = await createUser(prisma, { roles: [Role.RECITER] });
    const recitation = { studentId: h.id, passed: true, examinerId: examiner.id };
    await prisma.muddakirRecitation.createMany({ data: [{ ...recitation, stage: 1, recitedOn: day("08") }, { ...recitation, stage: 6, recitedOn: day("05"), isLegacy: true }] });

    const r = await getHafizReport(h.id, prisma, NOW);
    expect(r).toMatchObject({ enrolledOn: "2026-06-05", today: "2026-06-10" });
    expect(r.pages.prior).toEqual({ count: 3, ranges: [[1, 3]] });
    expect(r.pages.learned).toEqual({ count: 2, byDay: [{ on: "2026-06-06", ranges: [[10, 11]] }] });
    expect(r.pages.ribat).toBe(2);
    expect(r.recitations.map((x) => [x.stage, x.on, x.examiner])).toEqual([[1, "2026-06-08", examiner.nameAsInId], [6, null, null]]);
    expect(r.days.map((d) => d.status)).toEqual(["COMPLETE", "UNRECORDED", "UNRECORDED", "PENDING_MAKEUP", "OPEN"]);
    expect(r.regularity).toEqual({ done: 1, total: 3 });
  });

  it("للمدير والإداريّ وحدهما، والقراءة لا تغيّر شيئاً", async () => {
    const h = await hafiz();
    const call = async (roles: Role[], staff?: MuddakirStaffRole) => {
      const authId = `hafiz-report-${++seq}`;
      const user = await createUser(prisma, { roles, authId });
      if (staff) await prisma.muddakirStaff.create({ data: { userId: user.id, role: staff, assignedBy: user.id } });
      const req = new Request("http://t/", { headers: { authorization: `Bearer ${await mintJwt(authId)}` } });
      return (await GET(req, { params: Promise.resolve({ id: h.id }) })).status;
    };
    expect(await call([Role.SUPER_ADMIN])).toBe(200);
    expect(await call([], MuddakirStaffRole.ADMIN)).toBe(200);
    expect(await call([], MuddakirStaffRole.SUPERVISOR)).toBe(403);
    expect(await call([Role.GUARDIAN])).toBe(403);
    expect(await prisma.muddakirDay.count()).toBe(0);
  });
});
