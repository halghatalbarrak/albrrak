-- صور المسجد والمواسم في الشاشة التحفيزيّة (بند ١٠). وتلفاز البيت. إضافةٌ فقط: خمسة جداول جديدة، ولا مساس ببيانٍ قائم.
-- CreateTable
CREATE TABLE "DisplayImage" (
    "id" TEXT NOT NULL,
    "year" INTEGER,
    "slot" TEXT NOT NULL,
    "imageUrl" TEXT,
    "textAr" TEXT,
    "ordinal" INTEGER NOT NULL DEFAULT 0,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "durationSec" INTEGER,
    "prayers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "everyN" INTEGER,
    "startsOn" DATE,
    "endsOn" DATE,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),
    "deletedById" TEXT,

    CONSTRAINT "DisplayImage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DisplayYear" (
    "year" INTEGER NOT NULL,
    "perView" INTEGER NOT NULL DEFAULT 1,
    "durationSec" INTEGER NOT NULL DEFAULT 20,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DisplayYear_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "DisplaySeasonDate" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "season" TEXT NOT NULL,
    "nameAr" TEXT,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,

    CONSTRAINT "DisplaySeasonDate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DisplayConfig" (
    "id" TEXT NOT NULL,
    "hijriAdjust" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DisplayConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HomeTv" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "pairHash" TEXT NOT NULL,
    "pairUntil" TIMESTAMP(3) NOT NULL,
    "label" TEXT NOT NULL,
    "guardianId" TEXT,
    "studentId" TEXT,
    "linkedAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HomeTv_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HomeTv_tokenHash_key" ON "HomeTv"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "HomeTv_pairHash_key" ON "HomeTv"("pairHash");

-- CreateIndex
CREATE INDEX "HomeTv_guardianId_endedAt_idx" ON "HomeTv"("guardianId", "endedAt");

-- CreateIndex
CREATE INDEX "DisplayImage_year_slot_idx" ON "DisplayImage"("year", "slot");

-- CreateIndex
CREATE UNIQUE INDEX "DisplaySeasonDate_year_season_key" ON "DisplaySeasonDate"("year", "season");

