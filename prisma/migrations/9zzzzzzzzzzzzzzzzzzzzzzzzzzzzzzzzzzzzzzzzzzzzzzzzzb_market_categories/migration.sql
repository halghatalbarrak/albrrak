-- ج-١٢ب: تصنيفات البيدر + صور متعدّدة + ترتيب + نطاق.
-- بلا FKs (نمط الترحيلات المتأخّرة الآمن). إضافةٌ فقط — بلا حذف.

-- نطاق البند (الجميع / الحلقات / المدّكر)
CREATE TYPE "MarketScope" AS ENUM ('ALL', 'CIRCLES', 'MUDDAKIR');

-- جدول التصنيفات
CREATE TABLE "MarketItemCategory" (
  "id"        TEXT           NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  "nameAr"    TEXT           NOT NULL,
  "sortOrder" INTEGER        NOT NULL DEFAULT 0,
  "active"    BOOLEAN        NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW()
);

CREATE INDEX "MarketItemCategory_active_idx"     ON "MarketItemCategory"("active");
CREATE INDEX "MarketItemCategory_sortOrder_idx"  ON "MarketItemCategory"("sortOrder");

ALTER TABLE "MarketItemCategory" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "MarketItemCategory" USING (false);

-- إضافة حقول جديدة لبند البيدر
ALTER TABLE "MarketItem" ADD COLUMN "sortOrder"  INTEGER      NOT NULL DEFAULT 0;
ALTER TABLE "MarketItem" ADD COLUMN "imageUrls"  TEXT[]       NOT NULL DEFAULT '{}';
ALTER TABLE "MarketItem" ADD COLUMN "categoryId" TEXT;
ALTER TABLE "MarketItem" ADD COLUMN "scope"      "MarketScope" NOT NULL DEFAULT 'ALL';

CREATE INDEX "MarketItem_categoryId_idx" ON "MarketItem"("categoryId");
CREATE INDEX "MarketItem_sortOrder_idx"  ON "MarketItem"("sortOrder");
