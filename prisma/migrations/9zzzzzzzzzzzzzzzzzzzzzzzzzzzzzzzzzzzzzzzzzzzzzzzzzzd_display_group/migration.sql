-- ج-١٤: مجموعات العرض (DisplayGroup) + شريحة GROUP + حقل groupId على DisplaySlide
-- إضافيٌّ فقط: لا حذف لأعمدة، لا FK، LF endings.

-- ١. إضافة قيمة GROUP إلى enum DisplaySlideKind
ALTER TYPE "DisplaySlideKind" ADD VALUE IF NOT EXISTS 'GROUP';

-- ٢. إضافة حقل groupId على DisplaySlide (nullable، بلا FK)
ALTER TABLE "DisplaySlide" ADD COLUMN IF NOT EXISTS "groupId" TEXT;

-- ٣. إنشاء جدول DisplayGroup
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
