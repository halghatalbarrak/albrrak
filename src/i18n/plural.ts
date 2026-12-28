import type { Locale } from "@/lib/locale";
import { fill, num } from "@/lib/ui-format";

type Forms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

/** المعدود بصيغته في كلّ لغة. العربية على حال النصب كما في الشاشات («15 وجهاً»). */
const UNITS = {
  face: {
    ar: { one: "وجهاً", two: "وجهين", few: "{n} أوجه", many: "{n} وجهاً", other: "{n} وجه" },
    en: { one: "{n} page", other: "{n} pages" }, ru: { one: "{n} страница", few: "{n} страницы", many: "{n} страниц", other: "{n} страницы" },
  },
  time: {
    ar: { one: "مرة", two: "مرتين", few: "{n} مرات", many: "{n} مرة", other: "{n} مرة" },
    en: { one: "once", other: "{n} times" }, ru: { one: "{n} раз", few: "{n} раза", many: "{n} раз", other: "{n} раза" },
  },
  step: {
    ar: { one: "خطوة واحدة", two: "خطوتان", few: "{n} خطوات", many: "{n} خطوة", other: "{n} خطوة" },
    en: { one: "{n} step", other: "{n} steps" }, ru: { one: "{n} шаг", few: "{n} шага", many: "{n} шагов", other: "{n} шага" },
  },
  line: {
    ar: { one: "سطر", two: "سطران", few: "{n} أسطر", many: "{n} سطراً", other: "{n} سطر" },
    en: { one: "{n} line", other: "{n} lines" }, ru: { one: "{n} строка", few: "{n} строки", many: "{n} строк", other: "{n} строки" },
  },
  day: {
    ar: { other: "{n} يوم" },
    en: { one: "{n} day", other: "{n} days" }, ru: { one: "{n} день", few: "{n} дня", many: "{n} дней", other: "{n} дня" },
  },
  unit: {
    ar: { one: "وحدة", two: "وحدتان", few: "{n} وحدات", many: "{n} وحدة", other: "{n} وحدة" },
    en: { one: "{n} unit", other: "{n} units" }, ru: { one: "{n} урок", few: "{n} урока", many: "{n} уроков", other: "{n} урока" },
  },
  circle: {
    ar: { one: "حلقة", two: "حلقتان", few: "{n} حلقات", many: "{n} حلقة", other: "{n} حلقة" },
    en: { one: "{n} circle", other: "{n} circles" }, ru: { one: "{n} кружок", few: "{n} кружка", many: "{n} кружков", other: "{n} кружка" },
  },
  badge: {
    ar: { one: "وسام واحد", two: "وسامان", few: "{n} أوسمة", many: "{n} وساماً", other: "{n} وسام" },
    en: { one: "{n} badge", other: "{n} badges" }, ru: { one: "{n} награда", few: "{n} награды", many: "{n} наград", other: "{n} награды" },
  },
  station: {
    ar: { one: "محطة واحدة", two: "محطتان", few: "{n} محطات", many: "{n} محطة", other: "{n} محطة" },
    en: { one: "{n} station", other: "{n} stations" }, ru: { one: "{n} станция", few: "{n} станции", many: "{n} станций", other: "{n} станции" },
  },
  juz: {
    ar: { one: "جزءاً", two: "جزءين", few: "{n} أجزاء", many: "{n} جزءاً", other: "{n} جزء" },
    en: { one: "{n} juz", other: "{n} juz" }, ru: { one: "{n} джуз", few: "{n} джуза", many: "{n} джузов", other: "{n} джуза" },
  },
  exam: {
    ar: { one: "اختبار واحد", two: "اختباران", few: "{n} اختبارات", many: "{n} اختباراً", other: "{n} اختبار" },
    en: { one: "{n} exam", other: "{n} exams" }, ru: { one: "{n} экзамен", few: "{n} экзамена", many: "{n} экзаменов", other: "{n} экзамена" },
  },
  hafiz: {
    ar: { one: "حافظ واحد", two: "حافظان", few: "{n} حفّاظ", many: "{n} حافظاً", other: "{n} حافظ" },
    en: { one: "{n} hafiz", other: "{n} huffaz" }, ru: { one: "{n} хафиз", few: "{n} хафиза", many: "{n} хафизов", other: "{n} хафиза" },
  },
  // بعد «من»: «17 من 20 حافظاً».
  ofHafiz: {
    ar: { one: "حافظ واحد", two: "حافظين", few: "{n} حفّاظ", many: "{n} حافظاً", other: "{n} حافظ" },
    en: { one: "{n} hafiz", other: "{n} huffaz" }, ru: { one: "{n} хафиза", other: "{n} хафизов" },
  },
  // «وجه في اليوم».
  faceOf: {
    ar: { one: "وجه", two: "وجهان", few: "{n} أوجه", many: "{n} وجهاً", other: "{n} وجه" },
    en: { one: "{n} page", other: "{n} pages" }, ru: { one: "{n} страница", few: "{n} страницы", many: "{n} страниц", other: "{n} страницы" },
  },
  // بلا العدد: يُكتب كبيراً وحده.
  faceLearned: {
    ar: { one: "وجه حفظه", two: "وجهان حفظهما", few: "أوجه حفظها", many: "وجهاً حفظها", other: "وجه حفظه" },
    en: { one: "page memorised", other: "pages memorised" }, ru: { one: "страница выучена", few: "страницы выучено", many: "страниц выучено", other: "страницы выучено" },
  },
  dayInRow: {
    ar: { one: "يوم متتالٍ", two: "يومان متتاليان", few: "أيام متتالية", many: "يوماً متتالياً", other: "يوم متتالٍ" },
    en: { one: "day in a row", other: "days in a row" }, ru: { one: "день подряд", few: "дня подряд", many: "дней подряд", other: "дня подряд" },
  },
  juzHeard: {
    ar: { one: "جزء من القرآن", two: "جزءان من القرآن", few: "أجزاء من القرآن", many: "جزءاً من القرآن", other: "جزء من القرآن" },
    en: { other: "juz of the Quran" }, ru: { one: "джуз Корана", few: "джуза Корана", many: "джузов Корана", other: "джуза Корана" },
  },
  // تحت العدد الكبير: بلا العدد.
  hafizLabel: {
    ar: { one: "حافظ", two: "حافظان", few: "حفّاظ", many: "حافظاً", other: "حافظ" },
    en: { one: "hafiz", other: "huffaz" }, ru: { one: "хафиз", few: "хафиза", many: "хафизов", other: "хафиза" },
  },
  listenerLabel: {
    ar: { one: "مسمِّع", two: "مسمِّعان", few: "مسمِّعين", many: "مسمِّعاً", other: "مسمِّع" },
    en: { one: "listener", other: "listeners" }, ru: { one: "слушающий", other: "слушающих" },
  },
  faceLabel: {
    ar: { one: "وجه", two: "وجهان", few: "أوجه", many: "وجهاً", other: "وجه" },
    en: { one: "page", other: "pages" }, ru: { one: "страница", few: "страницы", many: "страниц", other: "страницы" },
  },
  juzEach: {
    ar: { one: "جزء لكل حافظ", two: "جزءان لكل حافظ", few: "أجزاء لكل حافظ", many: "جزءاً لكل حافظ", other: "جزء لكل حافظ" },
    en: { other: "juz per hafiz" }, ru: { one: "джуз на хафиза", few: "джуза на хафиза", many: "джузов на хафиза", other: "джуза на хафиза" },
  },
  // بلا العدد: يُعرض فوقه كبيراً.
  pointLabel: {
    ar: { one: "نقطة", two: "نقطتان", few: "نقاط", many: "نقطة", other: "نقطة" },
    en: { one: "point", other: "points" }, ru: { one: "балл", few: "балла", many: "баллов", other: "балла" },
  },
  faceThisMonth: {
    ar: { one: "وجه هذا الشهر", two: "وجهان هذا الشهر", few: "أوجه هذا الشهر", many: "وجهاً هذا الشهر", other: "وجه هذا الشهر" },
    en: { one: "page this month", other: "pages this month" }, ru: { one: "страница за месяц", few: "страницы за месяц", many: "страниц за месяц", other: "страницы за месяц" },
  },
  pageRead: {
    ar: { one: "صفحةٌ تُليت من كتاب الله", two: "صفحتان تُليتا من كتاب الله", few: "صفحات تُليت من كتاب الله", many: "صفحةً تُليت من كتاب الله", other: "صفحة تُليت من كتاب الله" },
    en: { one: "page of the Quran recited", other: "pages of the Quran recited" }, ru: { one: "страница Корана прочитана", few: "страницы Корана прочитано", many: "страниц Корана прочитано", other: "страницы Корана прочитано" },
  },
  ayahLabel: {
    ar: { one: "آية", two: "آيتان", few: "آيات", many: "آية", other: "آية" },
    en: { one: "ayah", other: "ayahs" }, ru: { one: "аят", few: "аята", many: "аятов", other: "аята" },
  },
  letterLabel: {
    ar: { one: "حرف", two: "حرفان", few: "أحرف", many: "حرفاً", other: "حرف" },
    en: { one: "letter", other: "letters" }, ru: { one: "буква", few: "буквы", many: "букв", other: "буквы" },
  },
  personLabel: {
    ar: { one: "طالب وحافظ", two: "طالبان وحافظان", few: "طلاب وحفّاظ", many: "طالباً وحافظاً", other: "طالب وحافظ" },
    en: { one: "student and hafiz", other: "students and huffaz" }, ru: { one: "ученик и хафиз", few: "ученика и хафиза", many: "учеников и хафизов", other: "ученика и хафиза" },
  },
  khatmLabel: {
    ar: { one: "ختمة", two: "ختمتان", few: "ختمات", many: "ختمة", other: "ختمة" },
    en: { one: "khatm", other: "khatms" }, ru: { one: "хатм", few: "хатма", many: "хатмов", other: "хатма" },
  },
  pageLabel: {
    ar: { one: "صفحة", two: "صفحتان", few: "صفحات", many: "صفحة", other: "صفحة" },
    en: { one: "page", other: "pages" }, ru: { one: "страница", few: "страницы", many: "страниц", other: "страницы" },
  },
  // حدّ المستوى: «خطآن فأقل»، و«أكثر من خطأين»، و«إلى 10».
  mistake: {
    ar: { one: "خطأ واحد", two: "خطآن", few: "{n} أخطاء", many: "{n} خطأً", other: "{n} خطأ" },
    en: { one: "{n} mistake", other: "{n} mistakes" }, ru: { one: "{n} ошибки", other: "{n} ошибок" },
  },
  mistakeOver: {
    ar: { one: "خطأ واحد", two: "خطأين", few: "{n} أخطاء", many: "{n} خطأً", other: "{n} خطأ" },
    en: { one: "{n} mistake", other: "{n} mistakes" }, ru: { one: "{n} ошибки", other: "{n} ошибок" },
  },
  mistakeUpTo: {
    ar: { one: "خطأ واحد", two: "خطأين", other: "{n}" },
    en: { one: "{n} mistake", other: "{n} mistakes" }, ru: { one: "{n} ошибки", other: "{n} ошибок" },
  },
  newFace: {
    ar: { one: "وجه جديد", two: "وجهان جديدان", few: "أوجه جديدة", many: "وجهاً جديداً", other: "وجه جديد" },
    en: { one: "new page", other: "new pages" }, ru: { one: "новая страница", few: "новые страницы", many: "новых страниц", other: "новой страницы" },
  },
} satisfies Record<string, Record<Locale, Forms>>;

export type CountedUnit = keyof typeof UNITS;

/** «وجهين» · «3 pages» · «5 страниц». */
export function counted(n: number, unit: CountedUnit, locale: Locale): string {
  const forms: Forms = UNITS[unit][locale];
  return fill(forms[new Intl.PluralRules(locale).select(n)] ?? forms.other, { n: num(n, locale) });
}

const PER_DAY: Record<Locale, string> = { ar: "{x}/يوم", en: "{x} a day", ru: "{x} в день" };
/** «3 أسطر/يوم» · «3 lines a day» · «3 строки в день». */
export const linesPerDay = (n: number, locale: Locale): string => fill(PER_DAY[locale], { x: counted(n, "line", locale) });
