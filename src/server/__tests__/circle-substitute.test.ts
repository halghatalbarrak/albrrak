import { AttendanceStatus, ProgramKey, Role, StudentState } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { DELETE, GET, PATCH, POST } from "@/app/api/circle-substitutes/route";
import { POST as MARK } from "@/app/api/circles/[id]/mark-attendance/route";
import { makkahDayDate } from "@/lib/makkah-day";
import { listRecordableCircles, markStudentAttendance } from "../attendance";
import { approveAttendanceDay, requestAttendanceUnlock } from "../attendance-lock";
import { appointArif } from "../arif";
import { createSubstitute, cancelSubstitute, listSubstituteNotices, markSubstituteSeen } from "../circle-substitute";
import { getCircleSessionBoard, recordHifz, recordTarseekh } from "../daily-session";
import { AuthorizationError } from "../errors";
import { declareHasadReadiness } from "../hasad";
import { mintJwt } from "../testing/auth";
import { createProgram, createStudent, createUser, seedMaraqiTrackForStudent } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";
import { getUploadTable } from "../upload-log";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const DAY = 86_400_000;
const shift = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const TODAY = makkahDayDate(new Date());

async function scaffold() {
  const program = await createProgram(prisma, ProgramKey.MARAQI);
  const mkCircle = async (nameAr: string, authId: string) => {
    const circle = await prisma.circle.create({ data: { nameAr, timeSlot: "ASR", gender: "MALE", programId: program.id } });
    const teacher = await createUser(prisma, { roles: [Role.TEACHER], authId });
    await prisma.circleTeacher.create({ data: { circleId: circle.id, teacherId: teacher.id } });
    return { circle, teacher };
  };
  const a = await mkCircle("حلقة أ", "sub-a");
  const b = await mkCircle("حلقة ب", "sub-b");
  const c = await mkCircle("حلقة ج", "sub-c");
  const manager = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER], authId: "sub-m" });
  const { student } = await createStudent(prisma);
  await prisma.student.update({ where: { id: student.id }, data: { state: StudentState.IN_MARAQI } });
  await prisma.enrollment.create({ data: { studentId: student.id, circleId: a.circle.id, programId: program.id } });
  await seedMaraqiTrackForStudent(prisma, student.id, { units: [{ unitNo: 1, startSurah: 114, startAyah: 1, endSurah: 114, endAyah: 6 }] });
  return { a, b, c, manager, student };
}
type S = Awaited<ReturnType<typeof scaffold>>;
/** صفٌّ مباشر: لاختبار مدّةٍ مضت لا يقبلها الإنشاء. */
const assign = (s: S, startsOn: string, endsOn: string) =>
  prisma.circleSubstitute.create({
    data: { circleId: s.a.circle.id, teacherId: s.a.teacher.id, substituteId: s.b.teacher.id, startsOn: new Date(startsOn), endsOn: new Date(endsOn), createdBy: s.a.teacher.id },
  });
const mark = (s: S, date: string, now?: Date) =>
  markStudentAttendance({ circleId: s.a.circle.id, studentId: s.student.id, status: AttendanceStatus.PRESENT, date, recorderId: s.b.teacher.id, now }, prisma);
const denied = (p: Promise<unknown>) => expect(p).rejects.toBeInstanceOf(AuthorizationError);

describe("صلاحية البديل: قبل المدّة وأثناءها وبعدها (بتوقيت مكّة)", () => {
  // المدّة ١٠–١٢ مايو ٢٠٢٦. منتصف ليل مكّة = ٢١:٠٠ UTC من اليوم السابق.
  const FROM = "2026-05-10", TO = "2026-05-12";
  it.each([
    ["قبلها بدقيقة", FROM, "2026-05-09T20:59:00Z", false],
    ["أوّل دقيقةٍ منها", FROM, "2026-05-09T21:00:00Z", true],
    ["آخر دقيقةٍ منها", TO, "2026-05-12T20:59:00Z", true],
    ["بعدها بدقيقة، ولو كان اليوم المرصود داخلها", TO, "2026-05-12T21:00:00Z", false],
    ["أثناءها، ليومٍ قبلها", "2026-05-09", "2026-05-10T09:00:00Z", false],
    ["أثناءها، ليومٍ بعدها", "2026-05-13", "2026-05-12T09:00:00Z", false],
  ])("%s", async (_n, date, now, allowed) => {
    const s = await scaffold();
    await assign(s, FROM, TO);
    if (!allowed) return denied(mark(s, date, new Date(now)));
    expect(await mark(s, date, new Date(now))).toEqual({ status: "PRESENT" });
    expect(await prisma.attendance.findFirstOrThrow({ where: { studentId: s.student.id } })).toMatchObject({ recordedBy: s.b.teacher.id });
  });

  it("الحفظ والترسيخ واللوحة: أثناءها فقط", async () => {
    const s = await scaffold();
    const hifz = () => recordHifz({ studentId: s.student.id, teacherId: s.b.teacher.id, date: TODAY, fromSurah: 114, fromAyah: 1, toSurah: 114, toAyah: 6, attempts: 1, mastered: true }, prisma);
    const tarseekh = () => recordTarseekh({ studentId: s.student.id, actorId: s.b.teacher.id, date: TODAY, done: true }, prisma);
    const board = () => getCircleSessionBoard(s.b.teacher.id, s.a.circle.id, TODAY, prisma);
    for (const f of [hifz, tarseekh, board]) await denied(f());
    const past = await assign(s, shift(TODAY, -5), shift(TODAY, -1));
    const future = await assign(s, shift(TODAY, 1), shift(TODAY, 5));
    for (const f of [hifz, tarseekh, board]) await denied(f());
    await prisma.circleSubstitute.deleteMany({ where: { id: { in: [past.id, future.id] } } });
    const now = await assign(s, TODAY, TODAY);
    await hifz();
    await tarseekh();
    expect((await board()).students).toHaveLength(1);
    await cancelSubstitute(s.a.teacher.id, now.id, prisma);
    for (const f of [hifz, tarseekh, board]) await denied(f());
  });

  it("يرى الحلقة بعلامتها ومدّتها أثناءها فقط", async () => {
    const s = await scaffold();
    expect((await listRecordableCircles(s.b.teacher.id, "circles", prisma)).map((c) => c.id)).toEqual([s.b.circle.id]);
    await assign(s, TODAY, shift(TODAY, 2));
    expect((await listRecordableCircles(s.b.teacher.id, "circles", prisma))[1]).toEqual({
      id: s.a.circle.id, nameAr: "حلقة أ", substitute: { startsOn: TODAY, endsOn: shift(TODAY, 2), teacherName: s.a.teacher.nameAsInId },
    });
  });

  it("ينقطع بتعطيل البديل، وبخروج الأصيل من الحلقة", async () => {
    const s = await scaffold();
    await assign(s, TODAY, TODAY);
    await mark(s, TODAY);
    await prisma.user.update({ where: { id: s.b.teacher.id }, data: { isActive: false } });
    await denied(mark(s, TODAY));
    await prisma.user.update({ where: { id: s.b.teacher.id }, data: { isActive: true } });
    await prisma.circleTeacher.updateMany({ where: { circleId: s.a.circle.id }, data: { endedAt: new Date() } });
    await denied(mark(s, TODAY));
  });
});

describe("لا صلاحية أخرى للبديل", () => {
  it("لا طلب فتح اليوم، ولا تعيين عريف، ولا حصاد، ولا توكيل غيره، ولا حلقةٌ ثالثة", async () => {
    const s = await scaffold();
    await assign(s, TODAY, shift(TODAY, 3));
    const by = s.b.teacher.id, circleId = s.a.circle.id;
    await denied(requestAttendanceUnlock({ circleId, date: TODAY, reason: "سبب", requestedBy: by }, prisma));
    await denied(appointArif({ circleId, arifUserId: "x", teacherId: by }, prisma));
    await denied(declareHasadReadiness({ studentId: s.student.id, stageId: "x", teacherId: by }, prisma));
    await denied(createSubstitute(by, { circleId, substituteId: s.c.teacher.id, startsOn: shift(TODAY, 4), endsOn: shift(TODAY, 5) }, prisma));
    await denied(approveAttendanceDay(s.c.circle.id, TODAY, by, prisma));
  });
});

describe("/api/circle-substitutes", () => {
  const call = async (authId: string, handler: (r: Request) => Promise<Response>, method: string, body?: object, query = "") => {
    const jwt = await mintJwt(authId);
    return handler(new Request(`http://t/api/circle-substitutes${query}`, { method, headers: { authorization: `Bearer ${jwt}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }));
  };
  const body = (s: S, over: object = {}) => ({ circleId: s.a.circle.id, substituteId: s.b.teacher.id, startsOn: TODAY, endsOn: shift(TODAY, 2), ...over });

  it("المعلّم يوكّل على حلقته، ويُشعَر البديل، ثمّ يُلغى فيُشعَر، ويُحفظ من وكّل ومن ألغى", async () => {
    const s = await scaffold();
    const res = await call("sub-a", POST, "POST", body(s));
    expect(res.status).toBe(200);
    const { id } = (await res.json()) as { id: string };
    const [notice] = await listSubstituteNotices(s.b.teacher.id, prisma);
    expect(notice).toMatchObject({ id, circleName: "حلقة أ", state: "active" });
    await markSubstituteSeen(s.c.teacher.id, id, prisma); // غيرُ صاحبه ⟵ لا أثر
    expect(await listSubstituteNotices(s.b.teacher.id, prisma)).toHaveLength(1);
    expect((await call("sub-b", PATCH, "PATCH", { id })).status).toBe(200);
    expect(await (await call("sub-b", GET, "GET", undefined, "?notices=1")).json()).toEqual({ notices: [] });
    expect((await call("sub-b", DELETE, "DELETE", { id })).status).toBe(403); // البديل لا يُلغي
    expect((await call("sub-m", DELETE, "DELETE", { id })).status).toBe(200);
    expect(await listSubstituteNotices(s.b.teacher.id, prisma)).toMatchObject([{ state: "cancelled" }]);
    expect(await prisma.circleSubstitute.findUniqueOrThrow({ where: { id } })).toMatchObject({ teacherId: s.a.teacher.id, createdBy: s.a.teacher.id, cancelledBy: s.manager.id });
  });

  it("الإدارة توكّل عن أيّ معلّم، والمعلّم على غير حلقته ⟵ 403", async () => {
    const s = await scaffold();
    expect((await call("sub-c", POST, "POST", body(s))).status).toBe(403);
    expect((await call("sub-m", POST, "POST", body(s))).status).toBe(200);
    expect(await prisma.circleSubstitute.findFirstOrThrow()).toMatchObject({ teacherId: s.a.teacher.id, createdBy: s.manager.id });
  });

  it("يُرفض: بديلٌ معطَّل، أو بلا حلقة، أو معلّم الحلقة نفسها، أو مدّةٌ متداخلة، أو ماضية", async () => {
    const s = await scaffold();
    const idle = await createUser(prisma, { roles: [Role.TEACHER] });
    await prisma.user.update({ where: { id: s.c.teacher.id }, data: { isActive: false } });
    const status = async (over: object) => { const r = await call("sub-m", POST, "POST", body(s, over)); return [r.status, ((await r.json()) as { key?: string }).key]; };
    for (const substituteId of [idle.id, s.c.teacher.id, s.a.teacher.id, s.manager.id]) expect(await status({ substituteId })).toEqual([400, "subTeacherInvalid"]);
    expect(await status({ startsOn: shift(TODAY, -1) })).toEqual([400, "subStartPast"]);
    expect(await status({ endsOn: shift(TODAY, -1) })).toEqual([400, "subEndBeforeStart"]);
    expect(await status({})).toEqual([200, undefined]);
    expect(await status({ startsOn: shift(TODAY, 2), endsOn: shift(TODAY, 4) })).toEqual([400, "subOverlap"]);
  });

  it("رصدٌ بلا توكيلٍ عبر الـAPI ⟵ 403، وبه ⟵ 201", async () => {
    const s = await scaffold();
    const jwt = await mintJwt("sub-b");
    const send = () => MARK(new Request("http://t/x", { method: "POST", headers: { authorization: `Bearer ${jwt}`, "content-type": "application/json" }, body: JSON.stringify({ studentId: s.student.id, status: "PRESENT", date: TODAY }) }), { params: Promise.resolve({ id: s.a.circle.id }) });
    expect((await send()).status).toBe(403);
    await assign(s, TODAY, TODAY);
    expect((await send()).status).toBe(201);
  });
});

describe("جدول الرفع: بالإنابة", () => {
  const cell = async (s: S) => (await getUploadTable([{ id: s.a.circle.id, nameAr: "حلقة أ", teacherName: "م", timeSlot: "ASR" }], [TODAY], new Date(), prisma))[0].cells[0];
  it("رصد البديل أو اعتماده ⟵ اسمه، واعتماد الأصيل ⟵ لا علامة", async () => {
    const s = await scaffold();
    await assign(s, TODAY, TODAY);
    expect((await cell(s)).onBehalf).toBeUndefined();
    await mark(s, TODAY);
    expect((await cell(s)).onBehalf).toBe(s.b.teacher.nameAsInId);
    await approveAttendanceDay(s.a.circle.id, TODAY, s.a.teacher.id, prisma);
    expect((await cell(s)).onBehalf).toBeUndefined();
  });
  it("تبقى العلامة بعد إلغاء التوكيل", async () => {
    const s = await scaffold();
    const { id } = await assign(s, TODAY, TODAY);
    await approveAttendanceDay(s.a.circle.id, TODAY, s.b.teacher.id, prisma);
    await cancelSubstitute(s.manager.id, id, prisma);
    expect((await cell(s)).onBehalf).toBe(s.b.teacher.nameAsInId);
  });
});
