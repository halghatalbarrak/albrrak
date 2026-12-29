-- الإنابة المؤقّتة لمشرفي مُدَّكِر، وحضور اللقاء الأسبوعيّ. إضافةٌ فقط.
CREATE TABLE "MuddakirDeputy" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "absentId" TEXT NOT NULL,
    "deputyId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "deputySeenAt" TIMESTAMP(3),
    "hafizSeenAt" TIMESTAMP(3),

    CONSTRAINT "MuddakirDeputy_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MuddakirDeputy_deputyId_endsOn_idx" ON "MuddakirDeputy"("deputyId", "endsOn");
CREATE INDEX "MuddakirDeputy_studentId_endsOn_idx" ON "MuddakirDeputy"("studentId", "endsOn");
CREATE INDEX "MuddakirDeputy_batchId_idx" ON "MuddakirDeputy"("batchId");

CREATE TABLE "MuddakirMeetingAttendance" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "weekStart" DATE NOT NULL,
    "status" TEXT NOT NULL,
    "markedBy" TEXT NOT NULL,
    "markedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MuddakirMeetingAttendance_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MuddakirMeetingAttendance_studentId_weekStart_key" ON "MuddakirMeetingAttendance"("studentId", "weekStart");

-- لا وصول لهما إلا من الخادم (كبقيّة الجداول).
ALTER TABLE "MuddakirDeputy" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MuddakirMeetingAttendance" ENABLE ROW LEVEL SECURITY;
