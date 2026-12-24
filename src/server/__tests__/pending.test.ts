import { ApplicationStatus, ApprovalKind, MarketItemApproval, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET as homeGET } from "@/app/api/admin/home/route";
import { GET as pendingCountGET } from "@/app/api/admin/pending-count/route";
import { GET as approvalsGET } from "@/app/api/approvals/route";
import { GET as applicationsGET } from "@/app/api/applications/route";
import { GET as ordersGET } from "@/app/api/admin/market/orders/route";
import { GET as giftsGET } from "@/app/api/admin/market/gifts/route";
import { GET as muddakirGET } from "@/app/api/muddakir/requests/route";
import { getMuddakirOverview } from "../muddakir-overview";
import type { AdminHomeData } from "../admin-home";
import { submitApplication } from "../application";
import { getSummary } from "../summary";
import { mintJwt } from "../testing/auth";
import { buildApplicationInput, createCircle, createProgram, createStudent, createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

let seq = 0;
async function login(role: Role) {
  const authId = `pending-${++seq}`;
  const user = await createUser(prisma, { roles: [role], authId });
  const jwt = await mintJwt(authId);
  const call = async <T,>(handler: (r: Request) => Promise<Response>): Promise<T> => {
    const res = await handler(new Request("http://t/x", { headers: { authorization: `Bearer ${jwt}` } }));
    expect(res.status).toBe(200);
    return (await res.json()) as T;
  };
  return { user, call };
}

/** معلَّقٌ من كلّ نوع، ومعه ما لا ينتظر المدير (مسلَّم، مرفوض، عند وليّ الأمر). */
async function seed() {
  const { student } = await createStudent(prisma);
  const circle = await createCircle(prisma);
  const by = "someone";
  const approval = (kind: ApprovalKind, subjectId: string, payload: object, status: "PENDING" | "REJECTED" = "PENDING") =>
    prisma.approval.create({ data: { kind, subjectType: "Student", subjectId, proposedBy: by, payload, status } });
  await approval(ApprovalKind.ABSENCE_EXCUSE, student.id, { targetStatus: "ABSENT_EXCUSED", date: "2026-05-10", reason: "سفر" });
  await approval(ApprovalKind.ATTENDANCE_UNLOCK, `${circle.id}:2026-05-10`, { circleId: circle.id, date: "2026-05-10", reason: "نسيان" });
  await approval(ApprovalKind.PLACEMENT_DECISION, student.id, { readsFluently: true, notes: "يقرأ نظراً" });
  await approval(ApprovalKind.GRADUATION, student.id, { studentId: student.id });
  await approval(ApprovalKind.STAGE_TRANSITION, student.id, {}); // بيانٌ ناقص: كان يُعَدّ ولا يُعرض
  await approval(ApprovalKind.ABSENCE_EXCUSE, student.id, { date: "2026-05-11" }, "REJECTED");

  const apply = async (nationalId: string) => submitApplication(await buildApplicationInput(prisma, { nationalId, guardianPhone: "0555000001" }), prisma);
  await apply("1011111111");
  await prisma.application.update({ where: { id: (await apply("1022222222")).id }, data: { status: ApplicationStatus.WAITLISTED } });
  await prisma.application.update({ where: { id: (await apply("1033333333")).id }, data: { deletedAt: new Date() } });

  const item = await prisma.marketItem.create({ data: { nameAr: "قلم", pricePoints: 5 } });
  await prisma.marketItem.create({ data: { nameAr: "هدية وليّ", pricePoints: 5, proposedPricePoints: 5, approvalStatus: MarketItemApproval.PENDING } });
  const buy = { studentId: student.id, marketItemId: item.id, pricePaid: 5, sellerUserId: by };
  await prisma.purchase.create({ data: { ...buy, createdAt: new Date("2026-05-01T00:00:00Z") } });
  await prisma.purchase.create({ data: { ...buy, deliveredAt: new Date() } });

  await prisma.muddakirAdminRequest.create({ data: { type: "SET_MODE", payload: {}, requestedBy: by } });
  await prisma.muddakirAdminRequest.create({ data: { type: "SET_MODE", payload: {}, requestedBy: by, status: "CANCELLED" } });
}

interface Approvals { transitions: unknown[]; graduations: unknown[]; others: { kind: string; name: string }[] }

describe("«طلبات تنتظرك»: كلّ عددٍ يساوي ما تعرضه صفحته", () => {
  it.each([Role.SUPER_ADMIN, Role.CIRCLE_MANAGER])("%s: العدّادات = القوائم نفسها", async (role) => {
    await seed();
    const { user, call } = await login(role);
    const { kpis } = await call<AdminHomeData>(homeGET);

    const a = await call<Approvals>(approvalsGET);
    expect(kpis.requests.approvals).toBe(a.transitions.length + a.graduations.length + a.others.length);
    expect(kpis.requests.approvals).toBe(5);
    expect(a.others.map((o) => o.kind).sort()).toEqual(["ABSENCE_EXCUSE", "ATTENDANCE_UNLOCK", "PLACEMENT_DECISION", "STAGE_TRANSITION"]);
    expect(a.others.every((o) => o.name !== "—")).toBe(true);

    const { applications } = await call<{ applications: unknown[] }>(applicationsGET);
    expect(kpis.requests.applications).toBe(applications.length);
    expect(applications).toHaveLength(2);
    expect(await call<{ pending: number }>(pendingCountGET)).toMatchObject({ pending: applications.length });

    const { orders } = await call<{ orders: { deliveredAt: string | null }[] }>(ordersGET);
    expect(kpis.requests.deliveries).toBe(orders.filter((o) => !o.deliveredAt).length);
    expect(orders.map((o) => !o.deliveredAt)).toEqual([true, false]); // ما ينتظر أوّلاً وإن كان أقدم
    expect(kpis.requests.gifts).toBe((await call<{ gifts: unknown[] }>(giftsGET)).gifts.length);

    const { pending } = await call<{ pending: unknown[] }>(muddakirGET);
    if (!(await prisma.program.findUnique({ where: { key: ProgramKey.MUDDAKIR } }))) await createProgram(prisma, ProgramKey.MUDDAKIR);
    expect((await getMuddakirOverview(prisma)).pendingRequests).toBe(pending.length); // في وضع المُدَّكِر وحده
    expect(kpis.requests).not.toHaveProperty("muddakir");
    expect(pending).toHaveLength(1);

    const cards = (await getSummary({ id: user.id, roles: [role] }, prisma)).cards;
    expect(cards.find((c) => c.key === "approvals")?.value).toBe("٥");
    expect(cards.find((c) => c.key === "apps")?.value).toBe("٢");
  });

  it("من لا يملك صفحات البتّ لا يُعَدّ له ما لا يفتحه", async () => {
    await seed();
    const { call } = await login(Role.TECH_ADMIN);
    const home = await call<AdminHomeData>(homeGET);
    expect(home.kpis.requests).toMatchObject({ applications: 0, deliveries: 0, gifts: 0, approvals: 0 });
    expect(home.requests).toEqual([]);
  });
});
