-- صور المنصّة التي تستبدلها الإدارة. إضافةٌ فقط: جدولٌ جديد بلا FK، ولا مساس ببيانٍ قائم.
-- CreateTable
CREATE TABLE "BrandAsset" (
    "key" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "updatedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrandAsset_pkey" PRIMARY KEY ("key")
);

-- للخادم وحده: RLS مفعّلٌ بلا أيّ سياسة، فلا يصل إليه anon ولا authenticated.
ALTER TABLE "BrandAsset" ENABLE ROW LEVEL SECURITY;
