-- «اليوم القرآنيّ»: التحضير ثمّ الإطلاق، ورقم لوحة كلّ مسمّع، والتوزيع الحيّ. إضافةٌ فقط، ولا يُمسّ صفٌّ قائم.
-- AlterTable
ALTER TABLE "QuranDay" ADD COLUMN     "launchedAt" TIMESTAMP(3),
ADD COLUMN     "launchedBy" TEXT,
ADD COLUMN     "live" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pausedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "QuranDayBoard" (
    "id" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "listenerUserId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OFF',

    CONSTRAINT "QuranDayBoard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuranDayAttendance" (
    "id" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "arrivedAt" TIMESTAMP(3),
    "pinnedTo" TEXT,
    "markedBy" TEXT NOT NULL,
    "markedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuranDayAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuranDayTurn" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "dayId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "listenerUserId" TEXT NOT NULL,
    "juzs" INTEGER[],
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "endedBy" TEXT,
    "heard" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "QuranDayTurn_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "QuranDayBoard_dayId_listenerUserId_key" ON "QuranDayBoard"("dayId", "listenerUserId");

-- CreateIndex
CREATE UNIQUE INDEX "QuranDayBoard_dayId_number_key" ON "QuranDayBoard"("dayId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "QuranDayAttendance_dayId_studentId_key" ON "QuranDayAttendance"("dayId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "QuranDayTurn_seq_key" ON "QuranDayTurn"("seq");

-- CreateIndex
CREATE INDEX "QuranDayTurn_dayId_studentId_idx" ON "QuranDayTurn"("dayId", "studentId");

-- CreateIndex
CREATE INDEX "QuranDayTurn_listenerUserId_endedAt_idx" ON "QuranDayTurn"("listenerUserId", "endedAt");

-- مقطعٌ نشطٌ واحدٌ للحافظ، وواحدٌ للمسمّع (Prisma لا يعبّر عن الفهرس الجزئيّ).
CREATE UNIQUE INDEX "QuranDayTurn_active_student_key" ON "QuranDayTurn"("studentId") WHERE "endedAt" IS NULL;
CREATE UNIQUE INDEX "QuranDayTurn_active_listener_key" ON "QuranDayTurn"("listenerUserId") WHERE "endedAt" IS NULL;
