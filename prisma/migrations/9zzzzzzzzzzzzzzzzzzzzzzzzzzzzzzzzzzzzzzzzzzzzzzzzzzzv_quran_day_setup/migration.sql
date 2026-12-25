-- «اليوم القرآنيّ» (المرحلة ٢): اليوم وضغطات التسميع. جدولان جديدان فارغان، ولا مساس بجدولٍ قائم.
CREATE TABLE "QuranDay" (
    "id" TEXT NOT NULL,
    "openedBy" TEXT NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedBy" TEXT,
    "closedAt" TIMESTAMP(3),
    CONSTRAINT "QuranDay_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "QuranDay_openedAt_idx" ON "QuranDay"("openedAt");
-- مفتوحٌ واحدٌ في الوقت نفسه.
CREATE UNIQUE INDEX "QuranDay_one_open_key" ON "QuranDay"(("closedAt" IS NULL)) WHERE "closedAt" IS NULL;

CREATE TABLE "QuranDayEvent" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "dayId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "listenerUserId" TEXT NOT NULL,
    "hizb" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "targetId" TEXT,
    "text" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "QuranDayEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "QuranDayEvent_seq_key" ON "QuranDayEvent"("seq");
CREATE INDEX "QuranDayEvent_dayId_studentId_idx" ON "QuranDayEvent"("dayId", "studentId");

-- RLS «service only»: لا وصول إلا عبر الخادم.
ALTER TABLE "QuranDay" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "QuranDay" USING (false);
ALTER TABLE "QuranDayEvent" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "QuranDayEvent" USING (false);
