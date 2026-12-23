-- الإجازات السنويّة للمدارس: يُدخلها المدير بنفسه، وتُستثنى أيّامها من حساب تاريخ الختمة.
-- جدولٌ جديدٌ فارغ: لا تواريخ مبذورة، ولا مساس بجدولٍ قائم.
CREATE TABLE "AnnualHoliday" (
    "id" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    CONSTRAINT "AnnualHoliday_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AnnualHoliday_startsOn_idx" ON "AnnualHoliday"("startsOn");

-- RLS «service only»: لا وصول إلا عبر الخادم.
ALTER TABLE "AnnualHoliday" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "AnnualHoliday" USING (false);
