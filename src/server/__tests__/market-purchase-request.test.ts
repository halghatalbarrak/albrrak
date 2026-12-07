/**
 * ج-١٢ج: حماية TOCTOU في موافقة/رفض/إلغاء طلب الشراء.
 * يثبت أنّ الحارس الذرّيّ (UPDATE … WHERE status=PENDING) يمنع:
 *   ١. موافقتين متزامنتين → خصمٌ واحد فقط + Purchase واحدة.
 *   ٢. رفضتين متزامنتين   → إعادةٌ واحدة فقط.
 *   ٣. إلغاءتين متزامنتين → إعادةٌ واحدة فقط.
 *   ٤. موافقة بعد رفض   → رسالة خطأ «ليس معلّقاً».
 */
import { GuardianLinkStatus, PointGrantSource, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import {
  selfPurchase,
  approvePurchaseRequest,
  rejectPurchaseRequest,
  cancelPurchaseRequest,
} from "../market";
import { getBalance } from "../economy";
import { ValidationError } from "../errors";
import { prisma, resetDb } from "../testing/helpers";
import { createStudent, createUser } from "../testing/factories";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

function under13Date(): Date {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 11);
  return d;
}

async function setup() {
  const { user: studentUser, student } = await createStudent(prisma);
  await prisma.user.update({ where: { id: studentUser.id }, data: { birthDate: under13Date() } });

  const guardianUser = await createUser(prisma, { roles: [Role.GUARDIAN] });
  await prisma.guardianLink.create({
    data: { guardianId: guardianUser.id, studentId: student.id, status: GuardianLinkStatus.ACTIVE },
  });

  // PointItem ثابت للتمويل (بلا FK على أي جدول)
  await prisma.pointItem.upsert({
    where: { id: "seed-fund" },
    create: { id: "seed-fund", nameAr: "تمويل اختبار", value: 1, grantSource: PointGrantSource.ADMIN, active: true },
    update: {},
  });
  // تمويل رصيد الطالب
  await prisma.pointTransaction.create({
    data: { studentId: student.id, pointItemId: "seed-fund", amount: 100, grantSource: PointGrantSource.ADMIN },
  });

  const admin = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] });
  const item = await prisma.marketItem.create({
    data: { nameAr: "قلم بيدر", pricePoints: 10, active: true },
  });

  return { studentUser, student, guardianUser, admin, item };
}

/** يُنشئ PurchaseRequest معلّقاً ويُعيد معرّفه. */
async function placePendingRequest(studentUserId: string, marketItemId: string): Promise<string> {
  const result = await selfPurchase(studentUserId, marketItemId, prisma);
  if (result.type !== "pending_guardian") throw new Error("expected pending_guardian");
  return result.requestId;
}

// ══════════════════════════════════════════════════════════════════
// ١. موافقتان متزامنتان
// ══════════════════════════════════════════════════════════════════
describe("١. موافقتان متزامنتان → خصمٌ واحد + Purchase واحدة", () => {
  it("واحدةٌ تنجح وواحدةٌ تُرفَض؛ Purchase لا تتكرّر", async () => {
    const { studentUser, student, guardianUser, item } = await setup();

    const balanceBefore = await getBalance(student.id, prisma);
    const reqId = await placePendingRequest(studentUser.id, item.id);
    const balanceAfterHold = await getBalance(student.id, prisma);
    expect(balanceAfterHold).toBe(balanceBefore - item.pricePoints);

    const results = await Promise.allSettled([
      approvePurchaseRequest(guardianUser.id, reqId, prisma),
      approvePurchaseRequest(guardianUser.id, reqId, prisma),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected  = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    // الحالة النهائية APPROVED
    const req = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqId } });
    expect(req.status).toBe("APPROVED");

    // Purchase واحدة فقط
    const purchases = await prisma.purchase.findMany({ where: { studentId: student.id } });
    expect(purchases).toHaveLength(1);

    // الرصيد لم يتغيّر بعد الموافقة (الحجز يصبح نهائياً)
    const balanceAfterApprove = await getBalance(student.id, prisma);
    expect(balanceAfterApprove).toBe(balanceBefore - item.pricePoints);
  });
});

// ══════════════════════════════════════════════════════════════════
// ٢. رفضتان متزامنتان
// ══════════════════════════════════════════════════════════════════
describe("٢. رفضتان متزامنتان → إعادةٌ واحدة فقط", () => {
  it("واحدةٌ تنجح وواحدةٌ تُرفَض؛ الرصيد يعود مرّةً واحدة", async () => {
    const { studentUser, student, guardianUser, item } = await setup();

    const balanceBefore = await getBalance(student.id, prisma);
    const reqId = await placePendingRequest(studentUser.id, item.id);

    const results = await Promise.allSettled([
      rejectPurchaseRequest(guardianUser.id, reqId, prisma),
      rejectPurchaseRequest(guardianUser.id, reqId, prisma),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);

    const req = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqId } });
    expect(req.status).toBe("REJECTED");

    // الرصيد عاد بالضبط إلى ما كان (لا إضافة مزدوجة)
    const balanceAfter = await getBalance(student.id, prisma);
    expect(balanceAfter).toBe(balanceBefore);
  });
});

// ══════════════════════════════════════════════════════════════════
// ٣. إلغاءتان متزامنتان
// ══════════════════════════════════════════════════════════════════
describe("٣. إلغاءتان متزامنتان → إعادةٌ واحدة فقط", () => {
  it("واحدةٌ تنجح وواحدةٌ تُرفَض؛ الرصيد يعود مرّةً واحدة", async () => {
    const { studentUser, student, item } = await setup();

    const balanceBefore = await getBalance(student.id, prisma);
    const reqId = await placePendingRequest(studentUser.id, item.id);

    const results = await Promise.allSettled([
      cancelPurchaseRequest(studentUser.id, reqId, prisma),
      cancelPurchaseRequest(studentUser.id, reqId, prisma),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);

    const req = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: reqId } });
    expect(req.status).toBe("CANCELLED");

    const balanceAfter = await getBalance(student.id, prisma);
    expect(balanceAfter).toBe(balanceBefore);
  });
});

// ══════════════════════════════════════════════════════════════════
// ٤. موافقة بعد رفض
// ══════════════════════════════════════════════════════════════════
describe("٤. موافقة بعد رفض → خطأ واضح", () => {
  it("يرمي purchaseRequestNotPending ولا يُنشئ Purchase", async () => {
    const { studentUser, student, guardianUser, item } = await setup();

    const reqId = await placePendingRequest(studentUser.id, item.id);
    await rejectPurchaseRequest(guardianUser.id, reqId, prisma);

    const err = await approvePurchaseRequest(guardianUser.id, reqId, prisma).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).key).toBe("purchaseRequestNotPending");

    const purchases = await prisma.purchase.findMany({ where: { studentId: student.id } });
    expect(purchases).toHaveLength(0);
  });
});
