-- §٢ و§١٩: وقت رفع المعلّم لحضور الحلقة — إضافيّ وقابل للفراغ.
-- الصفوف السابقة تبقى NULL (وقتٌ غير معروف)، ولا يُخمَّن لها وقت.
ALTER TABLE "Attendance" ADD COLUMN "uploadedAt" TIMESTAMP(3);
