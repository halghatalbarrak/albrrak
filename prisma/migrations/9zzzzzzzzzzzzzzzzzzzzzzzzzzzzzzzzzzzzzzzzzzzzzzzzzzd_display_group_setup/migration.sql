-- ج-١٤: حقل groupId على DisplaySlide + جدول DisplayGroup + RLS.
-- إضافيٌّ فقط: لا حذف لأعمدة، لا FK، LF endings.

-- ١. إضافة حقل groupId على DisplaySlide (nullable، بلا FK)
ALTER TABLE "DisplaySlide" ADD COLUMN IF NOT EXISTS "groupId" TEXT;

-- ٢. إنشاء جدول DisplayGroup
CREATE TABLE IF NOT EXISTS "DisplayGroup" (
  "id"          TEXT         NOT NULL,
  "screenId"    TEXT         NOT NULL,
  "nameAr"      TEXT         NOT NULL,
  "circleIds"   TEXT[]       NOT NULL DEFAULT '{}',
  "minStudents" INTEGER      NOT NULL DEFAULT 3,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt"   TIMESTAMP(3),
  "deletedById" TEXT,
  CONSTRAINT "DisplayGroup_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "DisplayGroup_screenId_idx"  ON "DisplayGroup"("screenId");
CREATE INDEX IF NOT EXISTS "DisplayGroup_deletedAt_idx" ON "DisplayGroup"("deletedAt");

-- ٣. RLS: الوصول عبر service role فقط
ALTER TABLE "DisplayGroup" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "DisplayGroup" USING (false);
