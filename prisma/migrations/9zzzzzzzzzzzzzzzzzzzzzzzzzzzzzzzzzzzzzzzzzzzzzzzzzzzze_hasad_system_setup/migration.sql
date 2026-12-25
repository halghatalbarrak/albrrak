-- نظام الحصاد (MARAQI_RULES الحكم ١٠). إضافةٌ فقط: لا يمسّ صفّاً قائماً.
CREATE TYPE "HasadType" AS ENUM ('HIZB', 'STAGE', 'SEASONAL', 'EMERGENCY', 'DRAW');
CREATE TYPE "HasadCaseStatus" AS ENUM ('DUE', 'AWAITING_APPROVAL', 'PASSED', 'RESTARTED', 'CANCELLED');
CREATE TYPE "HasadAttemptStatus" AS ENUM ('IN_PROGRESS', 'PASSED', 'FAILED');

ALTER TABLE "Hasad" ADD COLUMN "kind" "HasadType";

CREATE TABLE "HasadCase" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "kind" "HasadType" NOT NULL,
    "refId" TEXT NOT NULL DEFAULT '',
    "hizbIds" TEXT[],
    "status" "HasadCaseStatus" NOT NULL DEFAULT 'DUE',
    "dueAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "upToKey" INTEGER,
    "openedById" TEXT,
    "absences" INTEGER NOT NULL DEFAULT 0,
    "lastAbsentOn" DATE,
    "penalty" INTEGER,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HasadCase_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "HasadCase_studentId_status_idx" ON "HasadCase"("studentId", "status");
CREATE INDEX "HasadCase_status_dueAt_idx" ON "HasadCase"("status", "dueAt");
CREATE INDEX "HasadCase_kind_refId_idx" ON "HasadCase"("kind", "refId");
-- استحقاقٌ مفتوحٌ واحد لكلّ (طالب، نوع، مرجع): لا يتكرّر بضغطتين معاً.
CREATE UNIQUE INDEX "HasadCase_open_key" ON "HasadCase"("studentId", "kind", "refId") WHERE "status" IN ('DUE', 'AWAITING_APPROVAL');

CREATE TABLE "HasadAttempt" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "no" INTEGER NOT NULL,
    "examinerId" TEXT NOT NULL,
    "status" "HasadAttemptStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "upToKey" INTEGER NOT NULL,
    "steps" JSONB NOT NULL,
    "plannedSessions" INTEGER NOT NULL,
    "sessions" JSONB NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "reached" INTEGER NOT NULL DEFAULT 0,
    "findings" JSONB NOT NULL,
    "outcome" JSONB,
    "hasadId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "HasadAttempt_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "HasadAttempt_caseId_idx" ON "HasadAttempt"("caseId");
-- محاولةٌ جارية واحدة لكلّ استحقاق.
CREATE UNIQUE INDEX "HasadAttempt_open_key" ON "HasadAttempt"("caseId") WHERE "status" = 'IN_PROGRESS';
CREATE INDEX "HasadAttempt_studentId_idx" ON "HasadAttempt"("studentId");

CREATE TABLE "HasadSeason" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "circleIds" TEXT[],
    "openedById" TEXT NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HasadSeason_pkey" PRIMARY KEY ("id")
);

-- لا وصول لها إلا من الخادم (كبقيّة الجداول).
ALTER TABLE "HasadCase" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HasadAttempt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HasadSeason" ENABLE ROW LEVEL SECURITY;
