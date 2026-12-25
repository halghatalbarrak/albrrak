-- «تمت المتابعة» في «يحتاجون متابعة» (بند ٣). إضافةٌ فقط: جدولٌ جديد، ولا مساس ببيانٍ قائم.
CREATE TABLE "FollowUpDone" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "reasons" TEXT[],
    "note" TEXT,
    "doneBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMP(3),

    CONSTRAINT "FollowUpDone_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FollowUpDone_studentId_createdAt_idx" ON "FollowUpDone"("studentId", "createdAt");
