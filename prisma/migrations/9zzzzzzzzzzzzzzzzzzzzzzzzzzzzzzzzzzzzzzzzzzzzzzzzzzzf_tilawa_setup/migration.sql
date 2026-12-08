-- ج-١٦: مُعين التسميع (§١٣) — تفعيل الأداة لكلّ حافظ على حِدة (خلف إعداد البرنامج).
ALTER TABLE "MuddakirProfile" ADD COLUMN IF NOT EXISTS "tilawaEnabled" BOOLEAN NOT NULL DEFAULT false;
