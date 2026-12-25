-- البيدر: السعر بالريال، و«اقتراح هدية». إضافةٌ فقط، ولا يُمسّ صفٌّ قائم.
-- AlterTable
ALTER TABLE "MarketItem" ADD COLUMN     "priceRiyal" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "GiftSuggestion" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "reason" TEXT,
    "status" "MarketItemApproval" NOT NULL DEFAULT 'PENDING',
    "decisionReason" TEXT,
    "marketItemId" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "seenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GiftSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GiftSuggestion_studentId_idx" ON "GiftSuggestion"("studentId");

-- CreateIndex
CREATE INDEX "GiftSuggestion_status_idx" ON "GiftSuggestion"("status");
