-- §١٤: قرار الحصاد — يستمر أو يبدأ من البداية مع اختيار نقطة البداية.
-- ملف _enum منفصل: ADD VALUE لا يصلح في معاملة مع USE.
CREATE TYPE "HasadDecision" AS ENUM ('CONTINUE', 'RESTART');
