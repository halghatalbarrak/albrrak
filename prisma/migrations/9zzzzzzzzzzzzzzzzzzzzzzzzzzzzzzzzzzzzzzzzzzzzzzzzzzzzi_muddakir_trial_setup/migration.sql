-- الفترة التجريبية في مُدَّكِر: ملفّها، والسؤال الأسبوعيّ، ورسالة الترحيب الصوتيّة، وقالب شهادتها. إضافةٌ فقط.
ALTER TYPE "CertificateTemplate" ADD VALUE IF NOT EXISTS 'MUDDAKIR_TRIAL';

CREATE TABLE "MuddakirTrial" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "endedBy" TEXT,
    "welcomeHeardAt" TIMESTAMP(3),
    "companionId" TEXT,
    "companionSince" DATE,
    "letter" TEXT,
    "letterAt" TIMESTAMP(3),
    "certificateId" TEXT,

    CONSTRAINT "MuddakirTrial_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MuddakirTrial_studentId_key" ON "MuddakirTrial"("studentId");
CREATE INDEX "MuddakirTrial_endsOn_idx" ON "MuddakirTrial"("endsOn");
CREATE INDEX "MuddakirTrial_companionId_idx" ON "MuddakirTrial"("companionId");

CREATE TABLE "MuddakirTrialAnswer" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "weekNo" INTEGER NOT NULL,
    "answer" TEXT NOT NULL,
    "answeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenAt" TIMESTAMP(3),
    "seenBy" TEXT,

    CONSTRAINT "MuddakirTrialAnswer_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MuddakirTrialAnswer_studentId_weekNo_key" ON "MuddakirTrialAnswer"("studentId", "weekNo");

CREATE TABLE "MuddakirWelcome" (
    "id" TEXT NOT NULL,
    "audio" BYTEA NOT NULL,
    "mime" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "MuddakirWelcome_pkey" PRIMARY KEY ("id")
);

-- لا وصول لها إلا من الخادم (كبقيّة الجداول).
ALTER TABLE "MuddakirTrial" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MuddakirTrialAnswer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MuddakirWelcome" ENABLE ROW LEVEL SECURITY;
