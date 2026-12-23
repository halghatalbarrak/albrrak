-- §٤٢: ربط المانح بالحلقات التي يكفلها — بلا FK. المانح لا يرى إلا حلقاته.
CREATE TABLE "DonorCircle" (
    "id" TEXT NOT NULL,
    "donorId" TEXT NOT NULL,
    "circleId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    CONSTRAINT "DonorCircle_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DonorCircle_donorId_idx" ON "DonorCircle"("donorId");
CREATE INDEX "DonorCircle_circleId_idx" ON "DonorCircle"("circleId");

-- RLS «service only»: لا وصول إلا عبر الخادم.
ALTER TABLE "DonorCircle" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "DonorCircle" USING (false);
