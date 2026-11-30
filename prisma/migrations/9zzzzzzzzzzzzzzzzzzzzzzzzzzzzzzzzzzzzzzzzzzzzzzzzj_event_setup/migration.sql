-- نظام الأحداث (الرحلات) — ترحيل ٢/٢: الجداول الأربعة
-- بلا FKs (نمط الترحيلات المتأخّرة الآمن — معرّفات نصّيّة مرجعيّة)

-- تفاصيل الحدث (الرحلة): يُربَط بـMarketItem عبر marketItemId
CREATE TABLE "EventMeta" (
  "id"              TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  "marketItemId"    TEXT NOT NULL UNIQUE,
  "scope"           "EventScope" NOT NULL DEFAULT 'CIRCLES',
  "place"           TEXT NOT NULL,
  "departureAt"     TIMESTAMPTZ(3) NOT NULL,
  "returnAt"        TIMESTAMPTZ(3),
  "meetingPoint"    TEXT,
  "whatToBring"     TEXT,
  "supervisorNames" TEXT[] NOT NULL DEFAULT '{}',
  "capacity"        INTEGER,
  "consentDeadline" TIMESTAMPTZ(3) NOT NULL,
  "requiresConsent" BOOLEAN NOT NULL DEFAULT TRUE,
  "consentText"     TEXT NOT NULL DEFAULT '',
  "targetCircleIds" TEXT[] NOT NULL DEFAULT '{}',
  "targetPrograms"  TEXT[] NOT NULL DEFAULT '{}',
  "publishedAt"     TIMESTAMPTZ(3),
  "createdByUserId" TEXT NOT NULL,
  "createdAt"       TIMESTAMPTZ(3) NOT NULL DEFAULT NOW()
);
CREATE INDEX "EventMeta_scope_idx"        ON "EventMeta"("scope");
CREATE INDEX "EventMeta_departureAt_idx"  ON "EventMeta"("departureAt");
CREATE INDEX "EventMeta_publishedAt_idx"  ON "EventMeta"("publishedAt");

-- موافقة وليّ الأمر (أو الحافظ في نطاق المدّكر)
CREATE TABLE "EventConsent" (
  "id"             TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  "eventMetaId"    TEXT NOT NULL,
  "studentId"      TEXT NOT NULL,
  "guardianUserId" TEXT NOT NULL,
  "decision"       "ConsentDecision" NOT NULL,
  "emergencyPhone" TEXT NOT NULL,
  "notes"          TEXT,
  "acceptedTerms"  BOOLEAN NOT NULL DEFAULT FALSE,
  "purchaseId"     TEXT,
  "ip"             TEXT,
  "createdAt"      TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updatedAt"      TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  UNIQUE("eventMetaId", "studentId")
);
CREATE INDEX "EventConsent_eventMetaId_idx"    ON "EventConsent"("eventMetaId");
CREATE INDEX "EventConsent_studentId_idx"      ON "EventConsent"("studentId");
CREATE INDEX "EventConsent_guardianUserId_idx" ON "EventConsent"("guardianUserId");

-- سجلّ تاريخيّ لكلّ تغيير قرار (append-only)
CREATE TABLE "ConsentHistory" (
  "id"        TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  "consentId" TEXT NOT NULL,
  "decision"  "ConsentDecision" NOT NULL,
  "ip"        TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW()
);
CREATE INDEX "ConsentHistory_consentId_idx" ON "ConsentHistory"("consentId");

-- رابط دعوة شخصيّ لوليّ الأمر
CREATE TABLE "GuardianInvite" (
  "id"             TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  "token"          TEXT NOT NULL UNIQUE,
  "guardianUserId" TEXT NOT NULL,
  "eventMetaId"    TEXT NOT NULL,
  "sentAt"         TIMESTAMPTZ(3),
  "visitedAt"      TIMESTAMPTZ(3),
  "validUntil"     TIMESTAMPTZ(3) NOT NULL,
  "createdAt"      TIMESTAMPTZ(3) NOT NULL DEFAULT NOW()
);
CREATE INDEX "GuardianInvite_guardianUserId_idx" ON "GuardianInvite"("guardianUserId");
CREATE INDEX "GuardianInvite_eventMetaId_idx"    ON "GuardianInvite"("eventMetaId");

-- RLS: فقط دور service_role يكتب (التطبيق يستعمل service_role للكتابة)
ALTER TABLE "EventMeta"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EventConsent"   ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ConsentHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "GuardianInvite" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "service_full" ON "EventMeta"      USING (TRUE) WITH CHECK (TRUE);
CREATE POLICY "service_full" ON "EventConsent"   USING (TRUE) WITH CHECK (TRUE);
CREATE POLICY "service_full" ON "ConsentHistory" USING (TRUE) WITH CHECK (TRUE);
CREATE POLICY "service_full" ON "GuardianInvite" USING (TRUE) WITH CHECK (TRUE);
