-- «اليوم القرآنيّ» (المرحلة ١): المسمّعون. ثلاثة جداول جديدة فارغة، ولا مساس بجدولٍ قائم.
CREATE TABLE "MuddakirListenerInvite" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "stoppedAt" TIMESTAMP(3),
    CONSTRAINT "MuddakirListenerInvite_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MuddakirListenerInvite_token_key" ON "MuddakirListenerInvite"("token");
CREATE INDEX "MuddakirListenerInvite_createdAt_idx" ON "MuddakirListenerInvite"("createdAt");

CREATE TABLE "MuddakirListener" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "inviteId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stoppedAt" TIMESTAMP(3),
    CONSTRAINT "MuddakirListener_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MuddakirListener_userId_key" ON "MuddakirListener"("userId");

CREATE TABLE "MuddakirListening" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "listenerUserId" TEXT NOT NULL,
    "assignedBy" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    CONSTRAINT "MuddakirListening_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MuddakirListening_listenerUserId_endedAt_idx" ON "MuddakirListening"("listenerUserId", "endedAt");
-- نشطٌ واحدٌ لكلّ حافظ — فهرسٌ فريدٌ جزئيّ (نمط MuddakirSupervision).
CREATE UNIQUE INDEX "MuddakirListening_active_student_key" ON "MuddakirListening"("studentId") WHERE "endedAt" IS NULL;

-- RLS «service only»: لا وصول إلا عبر الخادم.
ALTER TABLE "MuddakirListenerInvite" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "MuddakirListenerInvite" USING (false);
ALTER TABLE "MuddakirListener" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "MuddakirListener" USING (false);
ALTER TABLE "MuddakirListening" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "MuddakirListening" USING (false);
