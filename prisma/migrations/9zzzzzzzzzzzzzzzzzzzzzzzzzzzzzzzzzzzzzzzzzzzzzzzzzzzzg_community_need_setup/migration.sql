-- احتياجات الحلقات العامّة ورسائل التواصل مع الإدارة. إضافةٌ فقط.
CREATE TABLE "CommunityNeed" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "description" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "CommunityNeed_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CommunityNeed_closedAt_createdAt_idx" ON "CommunityNeed"("closedAt", "createdAt");

CREATE TABLE "ContactMessage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "handledAt" TIMESTAMP(3),
    "handledById" TEXT,

    CONSTRAINT "ContactMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ContactMessage_handledAt_createdAt_idx" ON "ContactMessage"("handledAt", "createdAt");
CREATE INDEX "ContactMessage_userId_idx" ON "ContactMessage"("userId");

-- لا وصول لهما إلا من الخادم (كبقيّة الجداول).
ALTER TABLE "CommunityNeed" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ContactMessage" ENABLE ROW LEVEL SECURITY;
