-- ج-١٢ج: طلب شراء بانتظار موافقة ولي الأمر (للطلاب دون ١٣).
-- إضافةٌ فقط — بلا حذف. بلا FKs (نمط الترحيلات المتأخّرة الآمن).

CREATE TYPE "PurchaseRequestStatus" AS ENUM (
  'PENDING_GUARDIAN',
  'APPROVED',
  'REJECTED',
  'CANCELLED'
);

CREATE TABLE "PurchaseRequest" (
  "id"             TEXT                     NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  "studentId"      TEXT                     NOT NULL,
  "marketItemId"   TEXT                     NOT NULL,
  "pricePaid"      INTEGER                  NOT NULL,
  "status"         "PurchaseRequestStatus"  NOT NULL DEFAULT 'PENDING_GUARDIAN',
  "guardianUserId" TEXT,
  "holdTxnId"      TEXT,
  "purchaseId"     TEXT,
  "requestedAt"    TIMESTAMPTZ(3)           NOT NULL DEFAULT NOW(),
  "resolvedAt"     TIMESTAMPTZ(3)
);

CREATE INDEX "PurchaseRequest_studentId_idx"      ON "PurchaseRequest"("studentId");
CREATE INDEX "PurchaseRequest_guardianUserId_idx" ON "PurchaseRequest"("guardianUserId");
CREATE INDEX "PurchaseRequest_status_idx"         ON "PurchaseRequest"("status");

ALTER TABLE "PurchaseRequest" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "PurchaseRequest" USING (false);
