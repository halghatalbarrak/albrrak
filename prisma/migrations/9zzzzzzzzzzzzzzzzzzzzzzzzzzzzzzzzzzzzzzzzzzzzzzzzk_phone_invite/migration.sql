-- جدول دعوة وليّ الأمر بالجوال (بلا تخزين الجوال في الجدول)
CREATE TABLE "PhoneInvite" (
    "id"             TEXT NOT NULL,
    "token"          TEXT NOT NULL,
    "studentIds"     TEXT[] NOT NULL DEFAULT '{}',
    "eventMetaId"    TEXT NOT NULL,
    "validUntil"     TIMESTAMPTZ(3) NOT NULL,
    "sentAt"         TIMESTAMPTZ(3),
    "visitCount"     INTEGER NOT NULL DEFAULT 0,
    "resolvedUserId" TEXT,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PhoneInvite_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PhoneInvite_token_key"      ON "PhoneInvite"("token");
CREATE INDEX        "PhoneInvite_eventMetaId_idx" ON "PhoneInvite"("eventMetaId");
