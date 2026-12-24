-- إجازات المدارس ٢٠٢٧ كما أملاها المدير. إضافةٌ فقط: ما وُجدت إجازةٌ قائمةٌ تغطّي مدّته لا يُضاف ثانيةً.
INSERT INTO "AnnualHoliday" ("id", "nameAr", "startsOn", "endsOn", "createdBy", "updatedAt")
SELECT v.id, v.name, v.s, v.e, 'migration', CURRENT_TIMESTAMP
FROM (VALUES
  ('holiday_2027_mid_year', 'منتصف العام', DATE '2027-01-08', DATE '2027-01-16'),
  ('holiday_2027_founding_day', 'يوم التأسيس', DATE '2027-02-19', DATE '2027-02-22'),
  ('holiday_2027_eid_fitr', 'عيد الفطر', DATE '2027-02-26', DATE '2027-03-13'),
  ('holiday_2027_eid_adha', 'عيد الأضحى', DATE '2027-05-07', DATE '2027-05-22'),
  ('holiday_2027_summer', 'الصيفية', DATE '2027-06-25', DATE '2027-08-21')
) AS v(id, name, s, e)
WHERE NOT EXISTS (
  SELECT 1 FROM "AnnualHoliday" h
  WHERE h."deletedAt" IS NULL AND h."startsOn" <= v.s AND h."endsOn" >= v.e
);
