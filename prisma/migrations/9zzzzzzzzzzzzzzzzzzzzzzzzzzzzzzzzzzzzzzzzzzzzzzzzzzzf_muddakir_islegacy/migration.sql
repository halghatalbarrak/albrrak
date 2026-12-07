-- ج-١٥ب: تمييز الشهادات المُعتمدة سابقاً — isLegacy على MuddakirRecitation.
-- الشهادات المُدخَلة بـrecordLegacyStagesCert تُضبَط isLegacy=true وتُستبعد من الإحصاءات.
ALTER TABLE "MuddakirRecitation" ADD COLUMN IF NOT EXISTS "isLegacy" BOOLEAN NOT NULL DEFAULT false;
