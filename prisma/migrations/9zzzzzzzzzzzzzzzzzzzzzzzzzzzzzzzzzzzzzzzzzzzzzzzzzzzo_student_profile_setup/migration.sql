-- §٧ و§١٠: بيانات إضافة الطالب (نوع الهوية، الحالة الأسرية، نوع الجهة) وقوائمها.
-- أعمدة اختيارية فقط، والطلاب السابقون تبقى قيمهم null.
ALTER TABLE "Student" ADD COLUMN "idType" TEXT;
ALTER TABLE "Student" ADD COLUMN "familyStatus" TEXT;
ALTER TABLE "Student" ADD COLUMN "entityType" TEXT;

-- قوائم تُدار من «الإعدادات ← القوائم». kind: idType | familyStatus | entityType.
CREATE TABLE "ReferenceValue" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "ReferenceValue_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReferenceValue_kind_nameAr_key" ON "ReferenceValue"("kind", "nameAr");

INSERT INTO "ReferenceValue" ("id", "kind", "nameAr", "ordinal") VALUES
  ('id_national', 'idType', 'هوية وطنية', 1),
  ('id_iqama', 'idType', 'إقامة', 2),
  ('id_passport', 'idType', 'جواز سفر', 3),
  ('id_none', 'idType', 'بلا هوية', 4),
  ('fs_both', 'familyStatus', 'يعيش مع والديه', 1),
  ('fs_father', 'familyStatus', 'مع الأب', 2),
  ('fs_mother', 'familyStatus', 'مع الأم', 3),
  ('fs_no_father', 'familyStatus', 'يتيم الأب', 4),
  ('fs_no_mother', 'familyStatus', 'يتيم الأم', 5),
  ('fs_no_parents', 'familyStatus', 'يتيم الأبوين', 6),
  ('fs_other', 'familyStatus', 'أخرى', 7),
  ('et_mosque', 'entityType', 'حلقة مسجد', 1),
  ('et_school', 'entityType', 'مدرسة', 2),
  ('et_other', 'entityType', 'أخرى', 3);

-- RLS «service only»: لا وصول إلا عبر الخادم.
ALTER TABLE "ReferenceValue" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service only" ON "ReferenceValue" USING (false);
