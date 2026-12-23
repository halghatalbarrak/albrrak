-- §٢٨: أعمدة هدايا وليّ الأمر على MarketItem.
-- donorGuardianId: مَن أضافها هديةً (null = الإدارة).
-- audience/audienceStudentId/audienceCircleId: لمن الهدية.
-- rejectReason: سبب الرفض الإلزامي.
-- deliveryMode: طريقة الوصول (نص حر يصفها وليّ الأمر).

ALTER TABLE "MarketItem" ADD COLUMN "donorGuardianId" TEXT;
ALTER TABLE "MarketItem" ADD COLUMN "audience" "MarketAudience";
ALTER TABLE "MarketItem" ADD COLUMN "audienceStudentId" TEXT;
ALTER TABLE "MarketItem" ADD COLUMN "audienceCircleId" TEXT;
ALTER TABLE "MarketItem" ADD COLUMN "rejectReason" TEXT;
ALTER TABLE "MarketItem" ADD COLUMN "deliveryMode" TEXT;

CREATE INDEX "MarketItem_donorGuardianId_idx" ON "MarketItem"("donorGuardianId");
CREATE INDEX "MarketItem_audience_idx" ON "MarketItem"("audience");
