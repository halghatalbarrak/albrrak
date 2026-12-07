-- ج-١٥ب: موضع البداية (startPage) على MuddakirProfile + تمييز الشهادات القديمة (isLegacy).
ALTER TABLE "MuddakirProfile" ADD COLUMN IF NOT EXISTS "startPage" INTEGER;
ALTER TABLE "MuddakirRecitation" ADD COLUMN IF NOT EXISTS "isLegacy" BOOLEAN NOT NULL DEFAULT false;
