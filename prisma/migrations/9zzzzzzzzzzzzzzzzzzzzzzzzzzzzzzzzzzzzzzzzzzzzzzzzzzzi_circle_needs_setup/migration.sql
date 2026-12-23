-- §٤١: احتياجات الحلقة والمساهمات (زر «ساهِم» — تأكيد الإدارة يدوياً).
-- بلا FK. currentAmount يزيد فقط عند confirmedAt.

CREATE TABLE "CircleNeed" (
    "id" TEXT NOT NULL,
    "circleId" TEXT NOT NULL,
    "titleAr" TEXT NOT NULL,
    "descAr" TEXT,
    "type" "CircleNeedType" NOT NULL,
    "targetAmount" DECIMAL(10,2) NOT NULL,
    "currentAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CircleNeed_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CircleNeed_circleId_active_idx" ON "CircleNeed"("circleId", "active");

CREATE TABLE "CircleContribution" (
    "id" TEXT NOT NULL,
    "needId" TEXT NOT NULL,
    "guardianId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CircleContribution_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CircleContribution_needId_idx" ON "CircleContribution"("needId");
CREATE INDEX "CircleContribution_guardianId_idx" ON "CircleContribution"("guardianId");

-- RLS «service only»: لا وصول إلا عبر الخادم.
ALTER TABLE "CircleNeed" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "CircleNeed" USING (false);
ALTER TABLE "CircleContribution" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "CircleContribution" USING (false);
