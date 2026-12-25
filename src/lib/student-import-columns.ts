// أعمدة قالب استيراد الطلاب (بيانات نقيّة بلا تبعيّات) — يشاركها الخادم (التحليل) والعميل
// (تنزيل القالب). ولكلّ عمودٍ اسمه بلغة القارئ، ويُقبل الملفّ بأيّ لغةٍ منها. الترتيب ملزمٌ وهو ترتيب أعمدة ملفّ CSV.

export const IMPORT_COLUMNS = [
  { key: "studentName", ar: "اسم الطالب", en: "Student name", ru: "Имя ученика" },
  { key: "nationalId", ar: "رقم الهوية", en: "ID number", ru: "Номер удостоверения" },
  { key: "nationality", ar: "الجنسية", en: "Nationality", ru: "Гражданство" },
  { key: "birthDate", ar: "تاريخ الميلاد", en: "Birth date", ru: "Дата рождения" },
  { key: "studentGender", ar: "جنس الطالب", en: "Student gender", ru: "Пол ученика" },
  { key: "guardianName", ar: "اسم ولي الأمر", en: "Guardian name", ru: "Имя родителя" },
  { key: "guardianGender", ar: "جنس ولي الأمر", en: "Guardian gender", ru: "Пол родителя" },
  { key: "guardianRelation", ar: "صلة ولي الأمر", en: "Guardian relation", ru: "Родство родителя" },
  { key: "guardianPhone", ar: "جوال ولي الأمر", en: "Guardian phone", ru: "Телефон родителя" },
  { key: "studentPhone", ar: "جوال الطالب", en: "Student phone", ru: "Телефон ученика" },
  { key: "emergencyName", ar: "اسم جهة الطوارئ", en: "Emergency contact", ru: "Контакт на экстренный случай" },
  { key: "emergencyRelation", ar: "صلة جهة الطوارئ", en: "Emergency relation", ru: "Родство контакта" },
  { key: "emergencyPhone", ar: "جوال الطوارئ", en: "Emergency phone", ru: "Телефон контакта" },
  { key: "hifzAmount", ar: "مقدار الحفظ", en: "Amount memorized", ru: "Объём заученного" },
  // اختياريّ: برنامج الطالب في تسكينه. إن تُرك فارغًا فالبرنامج الافتراضيّ المُختار في صفحة الاستيراد.
  { key: "program", ar: "البرنامج", en: "Program", ru: "Программа" },
] as const;

export type ColumnKey = (typeof IMPORT_COLUMNS)[number]["key"];
