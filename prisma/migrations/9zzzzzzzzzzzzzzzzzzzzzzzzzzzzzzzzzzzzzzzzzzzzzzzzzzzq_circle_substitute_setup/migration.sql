-- توكيل معلّم بديل على حلقةٍ لمدّةٍ محدّدة. جدولٌ جديدٌ فارغ، ولا مساس بجدولٍ قائم.
-- لا FK (على نهج الجداول المتأخّرة). الإلغاء عمودٌ لا حذف، فيبقى السجلّ.
CREATE TABLE "CircleSubstitute" (
    "id" TEXT NOT NULL,
    "circleId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "substituteId" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "seenAt" TIMESTAMP(3),
    CONSTRAINT "CircleSubstitute_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CircleSubstitute_circleId_startsOn_idx" ON "CircleSubstitute"("circleId", "startsOn");
CREATE INDEX "CircleSubstitute_substituteId_endsOn_idx" ON "CircleSubstitute"("substituteId", "endsOn");

-- RLS «service only»: لا وصول إلا عبر الخادم.
ALTER TABLE "CircleSubstitute" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "CircleSubstitute" USING (false);
