-- «اليوم القرآنيّ» (المرحلة ٣): الاعتذار والإيقاف. جدولان جديدان وعمودٌ بقيمةٍ افتراضيّة، ولا مساس بسجلٍّ قائم.
ALTER TABLE "QuranDay" ADD COLUMN "makeup" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "QuranDayApology" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "dayId" TEXT,
    "reason" TEXT NOT NULL,
    "submittedBy" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    CONSTRAINT "QuranDayApology_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "QuranDayApology_studentId_dayId_idx" ON "QuranDayApology"("studentId", "dayId");
-- اعتذارٌ قائمٌ واحدٌ لليوم القادم.
CREATE UNIQUE INDEX "QuranDayApology_one_open_key" ON "QuranDayApology"("studentId") WHERE "dayId" IS NULL AND "status" <> 'REJECTED';

CREATE TABLE "QuranDaySuspension" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "suspendedBy" TEXT NOT NULL,
    "suspendedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "excuse" TEXT,
    "excuseBy" TEXT,
    "excuseAt" TIMESTAMP(3),
    "decision" TEXT,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "reason" TEXT,
    "makeupDate" DATE,
    "makeupDayId" TEXT,
    CONSTRAINT "QuranDaySuspension_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "QuranDaySuspension_studentId_dayId_key" ON "QuranDaySuspension"("studentId", "dayId");
CREATE INDEX "QuranDaySuspension_decision_makeupDayId_idx" ON "QuranDaySuspension"("decision", "makeupDayId");
-- إيقافٌ نشطٌ واحدٌ لكلّ حافظ.
CREATE UNIQUE INDEX "QuranDaySuspension_one_active_key" ON "QuranDaySuspension"("studentId") WHERE "decision" IS NULL;

-- RLS «service only»: لا وصول إلا عبر الخادم.
ALTER TABLE "QuranDayApology" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "QuranDayApology" USING (false);
ALTER TABLE "QuranDaySuspension" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "QuranDaySuspension" USING (false);
