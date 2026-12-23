-- §١٤: سجل القرعة (عجلة الحصاد الاختياري) + عمودا قرار الحصاد.
-- بلا FK (نمط الجداول المتأخرة الآمن). القرار إلزامي قبل اعتماد الجلسة.

ALTER TABLE "Hasad" ADD COLUMN "decision" "HasadDecision";
ALTER TABLE "Hasad" ADD COLUMN "restartFrom" TEXT;

CREATE TABLE "DrawLot" (
    "id" TEXT NOT NULL,
    "circleId" TEXT NOT NULL,
    "cycle" INTEGER NOT NULL,
    "studentId" TEXT NOT NULL,
    "drawnAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "drawnById" TEXT NOT NULL,
    "returned" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "DrawLot_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DrawLot_circleId_cycle_idx" ON "DrawLot"("circleId", "cycle");
CREATE INDEX "DrawLot_studentId_idx" ON "DrawLot"("studentId");

-- RLS «service only»: لا وصول إلا عبر الخادم.
ALTER TABLE "DrawLot" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "DrawLot" USING (false);
