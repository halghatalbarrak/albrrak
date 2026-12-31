-- مُدَّكِر: البتّ في طلب تغيير المسار ورأي المشرف فيه، وإشعارات البرنامج داخل المنصّة. إضافةٌ فقط.
CREATE TABLE "MuddakirTrackRequest" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "track" INTEGER NOT NULL,
    "opinion" TEXT,
    "opinionBy" TEXT,
    "opinionAt" TIMESTAMP(3),
    "decision" TEXT,
    "reason" TEXT,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MuddakirTrackRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MuddakirTrackRequest_eventId_key" ON "MuddakirTrackRequest"("eventId");
CREATE INDEX "MuddakirTrackRequest_studentId_idx" ON "MuddakirTrackRequest"("studentId");

CREATE TABLE "MuddakirNotice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "studentId" TEXT,
    "kind" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenAt" TIMESTAMP(3),

    CONSTRAINT "MuddakirNotice_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MuddakirNotice_userId_seenAt_idx" ON "MuddakirNotice"("userId", "seenAt");
CREATE INDEX "MuddakirNotice_studentId_idx" ON "MuddakirNotice"("studentId");

-- لا وصول لها إلا من الخادم (كبقيّة الجداول).
ALTER TABLE "MuddakirTrackRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MuddakirNotice" ENABLE ROW LEVEL SECURITY;
