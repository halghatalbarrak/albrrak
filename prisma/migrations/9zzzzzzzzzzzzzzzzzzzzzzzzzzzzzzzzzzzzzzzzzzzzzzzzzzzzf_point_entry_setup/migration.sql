-- كشف النقاط: سبب كلّ حركةٍ من نقاط مُدَّكِر والحصاد. إضافةٌ فقط.
CREATE TABLE "PointEntry" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "rule" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "code" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "facts" JSONB NOT NULL,
    "transactionId" TEXT,
    "reversedAt" TIMESTAMP(3),
    "reversedById" TEXT,
    "reversalId" TEXT,
    "reversedAmount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PointEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PointEntry_studentId_day_idx" ON "PointEntry"("studentId", "day");
CREATE INDEX "PointEntry_rule_ref_idx" ON "PointEntry"("rule", "ref");
-- لا تكرار: سطرٌ قائمٌ واحدٌ لكلّ استحقاق.
CREATE UNIQUE INDEX "PointEntry_live_key" ON "PointEntry"("studentId", "rule", "ref") WHERE "reversedAt" IS NULL;

-- لا وصول لها إلا من الخادم (كبقيّة الجداول).
ALTER TABLE "PointEntry" ENABLE ROW LEVEL SECURITY;

-- يبدأ النظام من يوم الترحيل بتوقيت مكّة: لا أثر رجعيّاً.
INSERT INTO "Setting" ("id", "key", "value")
SELECT 'points-starts-on', 'points.startsOn', to_jsonb(to_char(now() AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD'))
WHERE NOT EXISTS (SELECT 1 FROM "Setting" WHERE "programId" IS NULL AND "key" = 'points.startsOn');
