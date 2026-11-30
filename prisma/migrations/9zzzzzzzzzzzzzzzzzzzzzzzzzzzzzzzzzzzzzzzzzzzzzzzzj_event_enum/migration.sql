-- نظام الأحداث (الرحلات) — ترحيل ١/٢: enums وعمود النوع في MarketItem
-- الوقت المعجميّ: 9zzzz...j (بعد student_note i)

CREATE TYPE "MarketItemType" AS ENUM ('PRODUCT', 'EVENT');
CREATE TYPE "EventScope"     AS ENUM ('CIRCLES', 'MUDDAKIR');
CREATE TYPE "ConsentDecision" AS ENUM ('APPROVED', 'REJECTED');

-- يضاف itemType إلى MarketItem بقيمة افتراضيّة PRODUCT لكلّ السجلّات الموجودة
ALTER TABLE "MarketItem" ADD COLUMN "itemType" "MarketItemType" NOT NULL DEFAULT 'PRODUCT';
CREATE INDEX "MarketItem_itemType_idx" ON "MarketItem"("itemType");
