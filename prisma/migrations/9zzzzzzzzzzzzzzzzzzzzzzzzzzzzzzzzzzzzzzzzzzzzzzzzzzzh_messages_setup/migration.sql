-- §٣١: نظام الرسائل الداخلية — محادثة + أعضاء + رسائل + قراءة.
-- بلا FK (نمط الجداول المتأخرة الآمن). لا حذف: الإخفاء بـhiddenAt.

CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL,
    "subject" TEXT,
    "isGroup" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ConversationMember" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hiddenAt" TIMESTAMP(3),
    CONSTRAINT "ConversationMember_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ConversationMember_conversationId_userId_key" ON "ConversationMember"("conversationId", "userId");
CREATE INDEX "ConversationMember_userId_hiddenAt_idx" ON "ConversationMember"("userId", "hiddenAt");
CREATE INDEX "ConversationMember_conversationId_idx" ON "ConversationMember"("conversationId");

CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Message_conversationId_createdAt_idx" ON "Message"("conversationId", "createdAt");
CREATE INDEX "Message_senderId_idx" ON "Message"("senderId");

CREATE TABLE "MessageRead" (
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MessageRead_pkey" PRIMARY KEY ("messageId", "userId")
);

CREATE INDEX "MessageRead_userId_idx" ON "MessageRead"("userId");

-- RLS «service only»: لا وصول إلا عبر الخادم.
ALTER TABLE "Conversation" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "Conversation" USING (false);
ALTER TABLE "ConversationMember" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "ConversationMember" USING (false);
ALTER TABLE "Message" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "Message" USING (false);
ALTER TABLE "MessageRead" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "MessageRead" USING (false);
