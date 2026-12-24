-- درجة الترسيخ والمراجعة ودقائق التأخّر — خاناتٌ اختياريّة، إضافيّةٌ وقابلةٌ للفراغ.
-- الصفوف السابقة تبقى NULL (غير مسجّل)، ولا يُخمَّن لها شيء.
CREATE TYPE "RecitationGrade" AS ENUM ('EXCELLENT', 'GOOD', 'WEAK');
ALTER TABLE "DailySession" ADD COLUMN "tarseekhGrade" "RecitationGrade", ADD COLUMN "murajaahGrade" "RecitationGrade";
ALTER TABLE "Attendance" ADD COLUMN "lateMinutes" INTEGER;
