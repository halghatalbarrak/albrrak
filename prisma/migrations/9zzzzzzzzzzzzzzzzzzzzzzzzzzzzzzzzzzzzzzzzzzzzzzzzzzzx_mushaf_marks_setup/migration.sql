-- بند ١٢: مواضع الأخطاء على المصحف ومراجعتها. إضافة جدولين فقط، بلا مساسٍ بأيّ بيانٍ قائم.
-- CreateTable
CREATE TABLE "MushafMark" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "refId" TEXT,
    "surah" INTEGER NOT NULL,
    "ayah" INTEGER NOT NULL,
    "word" INTEGER NOT NULL DEFAULT 0,
    "page" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "recordedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "MushafMark_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MushafReview" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "surah" INTEGER NOT NULL,
    "ayah" INTEGER NOT NULL,
    "word" INTEGER NOT NULL DEFAULT 0,
    "reviewedBy" TEXT NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MushafReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MushafMark_studentId_removedAt_idx" ON "MushafMark"("studentId", "removedAt");

-- CreateIndex
CREATE INDEX "MushafMark_refId_idx" ON "MushafMark"("refId");

-- CreateIndex
CREATE INDEX "MushafReview_studentId_reviewedAt_idx" ON "MushafReview"("studentId", "reviewedAt");

