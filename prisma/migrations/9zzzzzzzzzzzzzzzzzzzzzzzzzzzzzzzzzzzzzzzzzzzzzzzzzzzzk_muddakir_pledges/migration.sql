-- مُدَّكِر: تعهّد الحافظ الموقَّع، وإيقافه لغيابه عن اللقاء الأسبوعيّ، ويوم بدء العدّ. إضافةٌ فقط.
CREATE TABLE "MuddakirPledge" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "strokes" JSONB NOT NULL,
    "signedBy" TEXT NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MuddakirPledge_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MuddakirPledge_ref_key" ON "MuddakirPledge"("ref");
CREATE INDEX "MuddakirPledge_studentId_idx" ON "MuddakirPledge"("studentId");

-- مستندٌ موقَّع: لا يُعدَّل بعد حفظه.
CREATE FUNCTION "muddakir_pledge_locked"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'MuddakirPledge is immutable';
END $$;
CREATE TRIGGER "MuddakirPledge_immutable" BEFORE UPDATE ON "MuddakirPledge" FOR EACH ROW EXECUTE FUNCTION "muddakir_pledge_locked"();

CREATE TABLE "MuddakirMeetingStop" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "weekStart" DATE NOT NULL,
    "stoppedBy" TEXT NOT NULL,
    "stoppedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decision" TEXT,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "MuddakirMeetingStop_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MuddakirMeetingStop_studentId_decision_idx" ON "MuddakirMeetingStop"("studentId", "decision");
-- إيقافٌ قائمٌ واحد للحافظ.
CREATE UNIQUE INDEX "MuddakirMeetingStop_open_key" ON "MuddakirMeetingStop"("studentId") WHERE "decision" IS NULL;

-- لا وصول لهما إلا من الخادم (كبقيّة الجداول).
ALTER TABLE "MuddakirPledge" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MuddakirMeetingStop" ENABLE ROW LEVEL SECURITY;

-- لا أثر رجعيّاً: لا يُعدّ غيابٌ ولا يُطلب تعهّدٌ لما قبل هذا اليوم.
INSERT INTO "Setting" ("id", "key", "value")
SELECT 'muddakir-pledges-start', 'muddakir.pledgesStartOn', to_jsonb(to_char(now() AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD'))
WHERE NOT EXISTS (SELECT 1 FROM "Setting" WHERE "programId" IS NULL AND "key" = 'muddakir.pledgesStartOn');
