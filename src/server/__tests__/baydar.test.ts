import { GuardianLinkStatus, MarketScope, MuddakirStaffRole, PointGrantSource, ProgramKey, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import * as adminItems from "@/app/api/admin/market/route";
import * as adminGifts from "@/app/api/admin/market/gifts/route";
import * as adminSettings from "@/app/api/admin/market/settings/route";
import * as adminSuggestions from "@/app/api/admin/market/suggestions/route";
import * as bidder from "@/app/api/market/bidder/route";
import * as gifts from "@/app/api/market/gifts/route";
import * as detail from "@/app/api/market/items/[id]/route";
import * as items from "@/app/api/market/items/route";
import * as sell from "@/app/api/market/sell/route";
import * as suggestions from "@/app/api/market/suggestions/route";
import { pointsFor } from "@/lib/market-price";
import { getBalance } from "../economy";
import { listAllPurchasesForAdmin, listPendingRequestsForGuardian, listStudentPurchaseRequests, listStudentPurchases } from "../market";
import { enterKidMode } from "../kid-mode";
import { prisma, resetDb } from "../testing/helpers";
import { mintJwt } from "../testing/auth";
import { createCircle, createProgram, createStudent, createUser } from "../testing/factories";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

type Who = { id: string; authId: string | null } | { kid: string };
type Handler = (req: Request) => Promise<Response>;
let seq = 0;

async function call<T = Record<string, unknown>>(h: Handler, who: Who, o: { method?: string; body?: unknown; q?: string } = {}): Promise<{ status: number; body: T & { key?: string } }> {
  const headers: Record<string, string> = "kid" in who ? { cookie: `albrrak.kid=${who.kid}` } : { authorization: `Bearer ${await mintJwt(who.authId!)}` };
  const res = await h(new Request(`http://t/api${o.q ?? ""}`, { method: o.method ?? "GET", headers, ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }) }));
  return { status: res.status, body: await res.json() };
}
const user = (roles: Role[]) => createUser(prisma, { roles, authId: `baydar-${seq++}` });
const fund = (studentId: string, amount = 5000) => prisma.pointTransaction.create({ data: { studentId, pointItemId: "seed", amount, grantSource: PointGrantSource.ADMIN } });

/** طالبا حلقتين، وحافظٌ في المُدَّكِر، ووليُّ أمر أوّلهم. */
async function scene() {
  const maraqi = await createProgram(prisma, ProgramKey.MARAQI), muddakir = await createProgram(prisma, ProgramKey.MUDDAKIR);
  const circleA = await createCircle(prisma, maraqi.id), circleB = await createCircle(prisma, maraqi.id);
  const student = async (programId: string, circleId: string | null) => {
    const s = await createStudent(prisma), authId = `baydar-${seq++}`;
    await prisma.user.update({ where: { id: s.user.id }, data: { authId } });
    await prisma.student.update({ where: { id: s.student.id }, data: { state: "IN_MARAQI" } });
    await prisma.enrollment.create({ data: { studentId: s.student.id, programId, circleId } });
    await fund(s.student.id);
    return { id: s.user.id, authId, studentId: s.student.id };
  };
  const son = await student(maraqi.id, circleA.id), mate = await student(maraqi.id, circleA.id), far = await student(maraqi.id, circleB.id), hafiz = await student(muddakir.id, null);
  const guardian = await user([Role.GUARDIAN]), admin = await user([Role.CIRCLE_MANAGER]), seller = await user([Role.SELLER]);
  await prisma.guardianLink.create({ data: { guardianId: guardian.id, studentId: son.studentId, status: GuardianLinkStatus.ACTIVE } });
  return { circleA, circleB, son, mate, far, hafiz, guardian, admin, seller, students: [son, mate, far, hafiz] };
}
const seen = async (who: Who, q = "") => {
  const r = await call<{ items: { nameAr: string }[]; balance?: number }>(bidder.GET, who, { q });
  expect(r.status).toBe(200);
  return r.body.items.map((i) => i.nameAr).sort();
};
const add = (who: Who, body: object) => call<{ id: string }>(adminItems.POST, who, { method: "POST", body });
const settings = (who: Who, method = "GET", body?: object) => call<{ pricing: object; budget: { cost: number; unpriced: number; items: number }; changes: { id: string; from: number; to: number }[] }>(adminSettings[method as "GET"], who, { method, body });

describe("تسعير البيدر", () => {
  it("النقاط = السعر + 200، ولا تزيد على 3600", () => {
    const p = { add: 200, cap: 3600 };
    expect([1, 50, 99.5, 3399, 3400, 9000].map((r) => pointsFor(r, p))).toEqual([201, 250, 300, 3599, 3600, 3600]);
  });

  it("تغيير الإعدادات لا يغيّر جائزةً قائمة إلّا بـ«أعد التسعير» كما عُرض، وما لا سعر له يبقى، ولا رصيد يتغيّر", async () => {
    const { admin, students } = await scene();
    const priced = (await add(admin, { nameAr: "كرة", priceRiyal: 50, pricePoints: 250, stock: 2 })).body.id;
    const manual = (await add(admin, { nameAr: "دراجة", priceRiyal: 100, pricePoints: 5000 })).body.id;
    const free = (await add(admin, { nameAr: "قلم", pricePoints: 7 })).body.id;
    const points = async () => Object.fromEntries((await prisma.marketItem.findMany()).map((i) => [i.id, i.pricePoints]));
    const before = await points();
    expect(before).toEqual({ [priced]: 250, [manual]: 5000, [free]: 7 });

    const first = await settings(admin);
    expect(first.body.pricing).toEqual({ add: 200, cap: 3600, budget: 10000 });
    expect(first.body.budget).toMatchObject({ cost: 200, items: 3, unpriced: 1 }); // 50×2 + 100×1

    const saved = await settings(admin, "PUT", { add: 300, cap: 380, budget: 5000 });
    expect(saved.status).toBe(200);
    expect(await points()).toEqual(before);
    expect(saved.body.changes).toMatchObject([{ id: priced, from: 250, to: 350 }, { id: manual, from: 5000, to: 380 }]);

    // عُرض عليها غير ما صار ⟵ لا شيء يتغيّر.
    expect((await settings(admin, "POST", { changes: [{ id: priced, from: 250, to: 350 }, { id: manual, from: 4000, to: 380 }] })).body.key).toBe("marketRepriceStale");
    expect((await settings(admin, "POST", { changes: [{ id: free, from: 7, to: 300 }] })).body.key).toBe("marketRepriceStale");
    expect(await points()).toEqual(before);

    expect((await settings(admin, "POST", { changes: [{ id: priced, from: 250, to: 350 }] })).status).toBe(200);
    expect(await points()).toEqual({ ...before, [priced]: 350 });
    for (const s of students) expect(await getBalance(s.studentId)).toBe(5000);
  });

  it("عبارة الإعلان: تكتبها الإدارة وحدها، ولا تمسّ التسعير", async () => {
    const { son } = await scene();
    const admin = await user([Role.CIRCLE_MANAGER]);
    const put = (who: Who, adText: unknown) => call<{ adText: string; pricing: { add: number } }>(adminSettings.PUT, who, { method: "PUT", body: { adText } });
    expect((await put(son, "عبارة")).status).toBe(403);
    expect((await put(admin, " ")).status).toBe(400);
    expect((await put(admin, "أ".repeat(121))).status).toBe(400);
    expect((await put(admin, "  اقطف   ثمرتك ")).body).toMatchObject({ adText: "اقطف ثمرتك", pricing: { add: 200 } });
    expect((await call<{ adText: string }>(adminSettings.GET, admin)).body.adText).toBe("اقطف ثمرتك");
  });

  it("السعر بالريال للإدارة وحدها، وما نقاطه صفر لا يُعرض ولا يُجنى", async () => {
    const { admin, son, seller } = await scene();
    await add(admin, { nameAr: "كرة", priceRiyal: 50, pricePoints: 250 });
    const zero = await prisma.marketItem.create({ data: { nameAr: "بلا نقاط", pricePoints: 0 } });
    expect(await seen(son)).toEqual(["كرة"]);
    expect(JSON.stringify((await call(bidder.GET, son)).body)).not.toContain("priceRiyal");
    expect(JSON.stringify((await call(items.GET, seller)).body)).not.toContain("priceRiyal");
    expect((await call<{ items: object[] }>(adminItems.GET, admin)).body.items).toHaveLength(2);
    await prisma.studentCode.create({ data: { studentId: son.studentId, code: "ZERO22", expiresAt: new Date(Date.now() + 60_000) } });
    expect((await call(sell.POST, seller, { method: "POST", body: { code: "ZERO22", marketItemId: zero.id } })).body.key).toBe("marketPointsUnset");
    expect(await getBalance(son.studentId)).toBe(5000);
  });
});

describe("من يرى البيدر، ومن يملك ماذا", () => {
  it("كلّ دورٍ يشاهد المعروض للجميع بلا رصيد، ولا يصل إلى إدارةٍ ولا جنيٍ ولا هديةٍ ولا اقتراح", async () => {
    const { admin, son, guardian } = await scene();
    await add(admin, { nameAr: "للجميع", pricePoints: 10 });
    await add(admin, { nameAr: "خاصة", pricePoints: 10 });
    await prisma.marketItem.updateMany({ where: { nameAr: "خاصة" }, data: { targetStudentId: son.studentId } });
    const staff = await user([]);
    await prisma.muddakirStaff.create({ data: { userId: staff.id, role: MuddakirStaffRole.MANAGER, assignedBy: admin.id } });
    const viewers = [...(await Promise.all(([Role.TEACHER, Role.ARIF, Role.RECITER, Role.DONOR, Role.TECH_ADMIN] as const).map((r) => user([r])))), staff];
    for (const v of viewers) {
      const r = await call<{ items: { nameAr: string }[] }>(bidder.GET, v);
      expect(r.body.items.map((i) => i.nameAr)).toEqual(["للجميع"]);
      expect(r.body).not.toHaveProperty("balance");
      for (const [h, method, body] of [
        [adminItems.GET, "GET"], [adminItems.POST, "POST", { nameAr: "x", pricePoints: 1 }], [adminSettings.GET, "GET"], [adminSettings.PUT, "PUT", { add: 1 }], [adminSettings.POST, "POST", { changes: [] }],
        [adminGifts.GET, "GET"], [adminSuggestions.GET, "GET"], [adminSuggestions.PATCH, "PATCH", { id: "x", action: "reject", reason: "x" }],
        [items.GET, "GET"], [sell.POST, "POST", { code: "x", marketItemId: "x" }], [gifts.POST, "POST", { nameAr: "x" }],
      ] as [Handler, string, object?][]) expect((await call(h, v, { method, body })).status, `${method} ${JSON.stringify(body)}`).toBe(403);
      expect((await call(suggestions.POST, v, { method: "POST", body: { nameAr: "x" } })).status).toBeGreaterThanOrEqual(400);
      expect((await call(bidder.GET, v, { q: `?studentId=${son.studentId}` })).status).toBeGreaterThanOrEqual(400);
    }
    // وليّ الأمر والطالب وأمين البيدر: لا إدارة، والجني لأمين البيدر وحده.
    for (const who of [guardian, son]) for (const h of [adminItems.GET, adminSettings.GET, adminGifts.GET, adminSuggestions.GET, items.GET]) expect((await call(h, who)).status).toBe(403);
    expect((await call(items.GET, admin)).status).toBe(403);
    expect(await prisma.marketItem.count()).toBe(2);
  });

  it("للجميع / للحلقات / للمُدَّكِر: كلٌّ يرى ما له، وأمين البيدر يسلّم الحافظ جائزته", async () => {
    const { admin, son, hafiz, seller } = await scene();
    for (const [nameAr, scope] of [["ا", MarketScope.ALL], ["ب", MarketScope.CIRCLES], ["ج", MarketScope.MUDDAKIR]] as const) expect((await add(admin, { nameAr, scope, pricePoints: 10 })).status).toBe(201);
    expect(await seen(son)).toEqual(["ا", "ب"]);
    expect(await seen(hafiz)).toEqual(["ا", "ج"]);
    const item = async (nameAr: string) => (await prisma.marketItem.findFirstOrThrow({ where: { nameAr } })).id;
    const code = async (studentId: string) => (await prisma.studentCode.create({ data: { studentId, code: `CD${1000 + seq++}`, expiresAt: new Date(Date.now() + 60_000) } })).code;
    expect((await call(sell.POST, seller, { method: "POST", body: { code: await code(hafiz.studentId), marketItemId: await item("ب") } })).status).toBe(400);
    expect(await getBalance(hafiz.studentId)).toBe(5000);
    expect((await call(sell.POST, seller, { method: "POST", body: { code: await code(hafiz.studentId), marketItemId: await item("ج") } })).status).toBeLessThan(300);
    expect(await getBalance(hafiz.studentId)).toBe(4990);
  });
});

describe("صورة الثمرة", () => {
  it("المرفوعة في imageUrls تصل كلَّ من يراها: الطالب ووليّه والإدارة، وفي الطلبات والهدايا", async () => {
    const { admin, son, guardian } = await scene();
    const photo = { imageUrl: null, imageUrls: ["https://x.supabase.co/a.webp"] };
    const { id } = (await add(admin, { nameAr: "ساعة", pricePoints: 10, imageUrls: photo.imageUrls })).body;
    await prisma.marketItem.create({ data: { nameAr: "كرة", pricePoints: 0, imageUrls: photo.imageUrls, addedByUserId: guardian.id, approvalStatus: "PENDING", active: false } });
    await prisma.purchase.create({ data: { studentId: son.studentId, marketItemId: id, pricePaid: 10, sellerUserId: admin.id } });
    await prisma.purchaseRequest.create({ data: { studentId: son.studentId, guardianUserId: guardian.id, marketItemId: id, pricePaid: 10 } });

    type Items = { items: object[]; gifts: object[] };
    expect((await call<Items>(bidder.GET, son)).body.items).toMatchObject([photo]);
    expect((await call<Items>(bidder.GET, guardian, { q: `?studentId=${son.studentId}` })).body.items).toMatchObject([photo]);
    expect((await call<Items>(adminItems.GET, admin)).body.items).toMatchObject([photo]);
    expect((await call<Items>(adminGifts.GET, admin)).body.gifts).toMatchObject([photo]);
    expect((await call<Items>(gifts.GET, guardian)).body.gifts).toMatchObject([photo]);
    expect(await listStudentPurchases(son.id)).toMatchObject([photo]);
    expect(await listAllPurchasesForAdmin(admin.id)).toMatchObject([photo]);
    expect(await listPendingRequestsForGuardian(guardian.id)).toMatchObject([photo]);
    expect(await listStudentPurchaseRequests(son.id)).toMatchObject([photo]);
  });
});

describe("هدية وليّ الأمر", () => {
  const give = (who: Who, body: object) => call(gifts.POST, who, { method: "POST", body });
  const decide = (who: Who, body: object) => call(adminGifts.PATCH, who, { method: "PATCH", body });
  const pending = async (admin: Who) => (await call<{ gifts: { id: string; nameAr: string; suggestedPoints: number | null }[] }>(adminGifts.GET, admin)).body.gifts;

  it("لا تظهر قبل القبول، ثمّ يراها من هي له وحده، بلا اسم المُهدي، ولا تدخل الميزانية", async () => {
    const { circleA, son, mate, far, hafiz, guardian, admin, students } = await scene();
    const teacher = await user([Role.TEACHER]);
    expect((await give(guardian, { nameAr: "للابن", priceRiyal: 40, targetStudentId: son.studentId })).status).toBe(201);
    expect((await give(guardian, { nameAr: "للحلقة", priceRiyal: 9000, circleId: circleA.id })).status).toBe(201);
    expect((await give(guardian, { nameAr: "للكل" })).status).toBe(201);
    expect((await give(guardian, { nameAr: "لغير ابنه", targetStudentId: far.studentId })).status).toBe(403);
    for (const s of students) expect(await seen(s)).toEqual([]);

    const waiting = await pending(admin);
    expect(Object.fromEntries(waiting.map((g) => [g.nameAr, g.suggestedPoints]))).toEqual({ "للابن": 240, "للحلقة": 3600, "للكل": null });
    expect((await decide(guardian, { id: waiting[0].id, action: "approve", pricePoints: 1 })).status).toBe(403);
    for (const g of waiting) expect((await decide(admin, { id: g.id, action: "approve", pricePoints: g.suggestedPoints ?? 60 })).status).toBe(200);

    expect(await seen(son)).toEqual(["للابن", "للحلقة", "للكل"].sort());
    expect(await seen(mate)).toEqual(["للحلقة", "للكل"].sort());
    expect(await seen(far)).toEqual(["للكل"]);
    expect(await seen(hafiz)).toEqual(["للكل"]);
    expect(await seen(teacher)).toEqual(["للكل"]);
    expect(await seen(guardian, `?studentId=${son.studentId}`)).toHaveLength(3);

    const mine = await prisma.marketItem.findFirstOrThrow({ where: { nameAr: "للابن" } });
    const open = (who: Who) => call((r) => detail.GET(r, { params: Promise.resolve({ id: mine.id }) }), who);
    expect((await open(son)).status).toBe(200);
    expect((await open(mate)).status).toBe(400);
    const name = (await prisma.user.findUniqueOrThrow({ where: { id: guardian.id } })).nameAsInId;
    const raw = JSON.stringify([(await call(bidder.GET, son)).body, (await open(son)).body]);
    for (const secret of [name, guardian.id, "addedBy", "priceRiyal"]) expect(raw).not.toContain(secret);
    expect((await settings(admin)).body.budget).toMatchObject({ cost: 0, items: 0 });
    for (const s of students) expect(await getBalance(s.studentId)).toBe(5000);
  });

  it("الرفض بسببٍ يراه وليّ الأمر، ولا يُبتّ فيها مرّتين، ولا يرى غيره هداياه", async () => {
    const { guardian, admin } = await scene();
    await give(guardian, { nameAr: "هدية" });
    const [g] = await pending(admin);
    expect((await decide(admin, { id: g.id, action: "reject" })).status).toBe(400);
    expect((await decide(admin, { id: g.id, action: "approve", pricePoints: 0 })).status).toBe(400);
    expect((await decide(admin, { id: g.id, action: "reject", reason: "لا تناسب" })).status).toBe(200);
    expect((await decide(admin, { id: g.id, action: "approve", pricePoints: 5 })).status).toBe(400);
    const mine = (who: Who) => call<{ gifts: object[] }>(gifts.GET, who).then((r) => r.body.gifts);
    expect(await mine(guardian)).toMatchObject([{ nameAr: "هدية", status: "REJECTED", reason: "لا تناسب" }]);
    expect(await mine(await user([Role.GUARDIAN]))).toEqual([]);
  });
});

describe("اقتراح هدية", () => {
  type Mine = { suggestions: { id: string; nameAr: string; status: string; decisionReason: string | null; fresh: boolean }[] };
  const mine = (who: Who, q = "") => call<Mine>(suggestions.GET, who, { q });
  const suggest = (who: Who, nameAr: string) => call(suggestions.POST, who, { method: "POST", body: { nameAr, reason: "أحبّها" } });
  const decide = (who: Who, body: object) => call(adminSuggestions.PATCH, who, { method: "PATCH", body });

  it("ثلاثةٌ معلّقةٌ على الأكثر ولو أُرسلت معاً، ولا يرى طالبٌ اقتراح غيره، ويراه وليّه", async () => {
    const { son, mate, hafiz, guardian } = await scene();
    const sent = await Promise.all(["١", "٢", "٣", "٤", "٥"].map((n) => suggest(son, n)));
    expect(sent.filter((r) => r.status === 201)).toHaveLength(3);
    expect(sent.filter((r) => r.body.key === "suggestionLimit")).toHaveLength(2);
    expect((await suggest(hafiz, "ساعة")).status).toBe(201);
    expect((await suggest(mate, "  ")).body.key).toBe("suggestionNameRequired");
    expect((await mine(mate)).body.suggestions).toEqual([]);
    expect((await mine(mate, `?studentId=${son.studentId}`)).status).toBeGreaterThanOrEqual(400);
    expect((await mine(guardian, `?studentId=${son.studentId}`)).body.suggestions).toHaveLength(3);
    expect((await mine(guardian, `?studentId=${mate.studentId}`)).status).toBeGreaterThanOrEqual(400);
  });

  it("السبب مطلوبٌ في الحالين، والقبول يضيفها بسعرها ونقاطها وكميتها لمن اختير، ويُنبَّه الطالب مرّة", async () => {
    const { son, mate, guardian, admin, students } = await scene();
    for (const n of ["كتاب", "كرة", "ساعة"]) await suggest(son, n);
    const id = Object.fromEntries((await mine(son)).body.suggestions.map((s) => [s.nameAr, s.id]));
    const ok = { action: "approve", reason: "أحسنت", priceRiyal: 30, pricePoints: 230, stock: 2, showTo: "STUDENT" };
    expect((await decide(admin, { id: id["كتاب"], ...ok, reason: " " })).body.key).toBe("suggestionReasonRequired");
    expect((await decide(admin, { id: id["كتاب"], action: "reject" })).body.key).toBe("suggestionReasonRequired");
    for (const bad of [{ stock: 0 }, { priceRiyal: null }, { pricePoints: 0 }, { showTo: "x" }]) expect((await decide(admin, { id: id["كتاب"], ...ok, ...bad })).status, JSON.stringify(bad)).toBe(400);
    expect(await prisma.marketItem.count()).toBe(0);
    expect((await mine(son)).body.suggestions.every((s) => s.status === "PENDING")).toBe(true);
    for (const who of [son, guardian]) expect((await decide(who, { id: id["كتاب"], ...ok })).status).toBe(403);

    expect((await decide(admin, { id: id["كتاب"], ...ok })).status).toBe(200);
    expect((await decide(admin, { id: id["كتاب"], ...ok })).body.key).toBe("suggestionDecided");
    expect((await decide(admin, { id: id["كرة"], ...ok, showTo: "ALL" })).status).toBe(200);
    expect((await decide(admin, { id: id["ساعة"], action: "reject", reason: "غالية" })).status).toBe(200);
    expect(await seen(son)).toEqual(["كتاب", "كرة"].sort());
    expect(await seen(mate)).toEqual(["كرة"]);
    expect(await prisma.marketItem.findFirstOrThrow({ where: { nameAr: "كتاب" } })).toMatchObject({ priceRiyal: 30, pricePoints: 230, stock: 2 });
    expect((await settings(admin)).body.budget.cost).toBe(120);

    const after = (await mine(son)).body.suggestions;
    expect(after.every((s) => s.fresh)).toBe(true);
    expect(after.find((s) => s.nameAr === "ساعة")).toMatchObject({ status: "REJECTED", decisionReason: "غالية" });
    await call(suggestions.PATCH, son, { method: "PATCH" });
    expect((await mine(son)).body.suggestions.some((s) => s.fresh)).toBe(false);
    for (const s of students) expect(await getBalance(s.studentId)).toBe(5000);
  });

  it("من «وضع الطالب»: يرى بيدره ورصيده ويقترح، ولا يصل إلى غيره", async () => {
    const { son, mate, guardian } = await scene();
    const kid = { kid: await enterKidMode({ id: guardian.id, roles: guardian.roles, realActorId: guardian.id, impersonating: false, previewMode: false }, { studentId: son.studentId, code: "1234", session: { access_token: "a.b.c", refresh_token: "r" }, label: "iPhone" }, prisma) };
    expect((await call<{ balance: number }>(bidder.GET, kid)).body.balance).toBe(5000);
    expect((await suggest(kid, "كرة")).status).toBe(201);
    expect((await mine(son)).body.suggestions).toHaveLength(1);
    for (const h of [bidder.GET, suggestions.GET] as Handler[]) expect((await call(h, kid, { q: `?studentId=${mate.studentId}` })).status).toBeGreaterThanOrEqual(400);
    expect((await call(gifts.GET, kid)).status).toBeGreaterThanOrEqual(401);
  });
});
