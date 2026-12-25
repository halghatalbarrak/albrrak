-- وضع الطالب وربط جهازه (بند ١٤ و١٥). إضافةٌ فقط: أربعة جداول جديدة، ولا مساس ببيانٍ قائم.
-- CreateTable
CREATE TABLE "KidDevice" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "activeStudentId" TEXT,
    "sealed" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "KidDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KidDeviceChild" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "guardianId" TEXT NOT NULL,
    "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "KidDeviceChild_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KidLink" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "guardianId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KidLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KidCode" (
    "subjectId" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KidCode_pkey" PRIMARY KEY ("subjectId")
);

-- CreateIndex
CREATE UNIQUE INDEX "KidDevice_tokenHash_key" ON "KidDevice"("tokenHash");

-- CreateIndex
CREATE INDEX "KidDeviceChild_guardianId_endedAt_idx" ON "KidDeviceChild"("guardianId", "endedAt");

-- CreateIndex
CREATE UNIQUE INDEX "KidDeviceChild_deviceId_studentId_key" ON "KidDeviceChild"("deviceId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "KidLink_tokenHash_key" ON "KidLink"("tokenHash");

