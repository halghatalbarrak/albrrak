// أسماء السور بالحروف اللاتينيّة والروسيّة (نقلٌ للاسم لا ترجمةٌ لمعناه)، مفهرسةٌ من 1.
// المصدر: حزمتا npm المفتوحتان quran-json (اللاتينيّ) وquran-meta (الروسيّ). العربيّ من ./surah-names وحده.
import type { Locale } from "./locale";
import { surahName } from "./surah-names";

const EN: readonly string[] = [
  "",
  "Al-Fatihah", "Al-Baqarah", "Aal ’Imran", "An-Nisa", "Al-Ma’idah", "Al-An’am",
  "Al-A’raf", "Al-Anfal", "At-Tawbah", "Yunus", "Hud", "Yusuf",
  "Ar-Ra’d", "Ibrahim", "Al-Hijr", "An-Nahl", "Al-Isra", "Al-Kahf",
  "Maryam", "Taha", "Al-Anbiya", "Al-Hajj", "Al-Mu’minun", "An-Nur",
  "Al-Furqan", "Ash-Shu’ara", "An-Naml", "Al-Qasas", "Al-’Ankabut", "Ar-Rum",
  "Luqman", "As-Sajdah", "Al-Ahzab", "Saba", "Fatir", "Ya-Sin",
  "As-Saffat", "Sad", "Az-Zumar", "Ghafir", "Fussilat", "Ash-Shura",
  "Az-Zukhruf", "Ad-Dukhan", "Al-Jathiyah", "Al-Ahqaf", "Muhammad", "Al-Fath",
  "Al-Hujurat", "Qaf", "Adh-Dhariyat", "At-Tur", "An-Najm", "Al-Qamar",
  "Ar-Rahman", "Al-Waqi’ah", "Al-Hadid", "Al-Mujadilah", "Al-Hashr", "Al-Mumtahanah",
  "As-Saff", "Al-Jumu’ah", "Al-Munafiqun", "At-Taghabun", "At-Talaq", "At-Tahrim",
  "Al-Mulk", "Al-Qalam", "Al-Haqqah", "Al-Ma’arij", "Nuh", "Al-Jinn",
  "Al-Muzzammil", "Al-Muddaththir", "Al-Qiyamah", "Al-Insan", "Al-Mursalat", "An-Naba",
  "An-Nazi’at", "’Abasa", "At-Takwir", "Al-Infitar", "Al-Mutaffifin", "Al-Inshiqaq",
  "Al-Buruj", "At-Tariq", "Al-A’la", "Al-Ghashiyah", "Al-Fajr", "Al-Balad",
  "Ash-Shams", "Al-Layl", "Ad-Duha", "Ash-Sharh", "At-Tin", "Al-’Alaq",
  "Al-Qadr", "Al-Bayyinah", "Az-Zalzalah", "Al-’Adiyat", "Al-Qari’ah", "At-Takathur",
  "Al-’Asr", "Al-Humazah", "Al-Fil", "Quraysh", "Al-Ma’un", "Al-Kawthar",
  "Al-Kafirun", "An-Nasr", "Al-Masad", "Al-Ikhlas", "Al-Falaq", "An-Nas",
];

const RU: readonly string[] = [
  "",
  "Аль-Фатиха", "Аль-Бакара", "Аль ’Имран", "Ан-Ниса", "Аль-Маида", "Аль-Ан’ам",
  "Аль-А’раф", "Аль-Анфаль", "Ат-Тауба", "Юнус", "Худ", "Юсуф",
  "Ар-Ра’д", "Ибрахим", "Аль-Хиджр", "Ан-Нахль", "Аль-Исра", "Аль-Кяхф",
  "Марьям", "Та ха", "Аль-Анбия", "Аль-Хаджж", "Аль-Му’минун", "Ан-Нур",
  "Аль-Фуркан", "Аш-Шу’ара", "Ан-Намль", "Аль-Касас", "Аль-’Анкабут", "Ар-Рум",
  "Лукман", "Ас-Саджда", "Аль-Ахзаб", "Саба’", "Фатыр", "Йа син",
  "Ас-Саффат", "Сад", "Аз-Зумар", "Гафир", "Фуссылят", "Аш-Шура",
  "Аз-Зухруф", "Ад-Духан", "Аль-Джасия", "Аль-Ахкаф", "Мухаммад", "Аль-Фатх",
  "Аль-Худжурат", "Каф", "Аз-Зарият", "Ат-Тур", "Ан-Наджм", "Аль-Камар",
  "Ар-Рахман", "Аль-Ваки’а", "Аль-Хадид", "Аль-Муджадиля", "Аль-Хашр", "Аль-Мумтахана",
  "Ас-Сафф", "Аль-Джуму’а", "Аль-Мунафикун", "Ат-Тагабун", "Ат-Таляк", "Ат-Тахрим",
  "Аль-Мульк", "Аль-Калям", "Аль-Хакка", "Аль-Ма’аридж", "Нух", "Аль-Джинн",
  "Аль-Муззаммиль", "Аль-Муддассир", "Аль-Кияма", "Аль-Инсан", "Аль-Мурсалят", "Ан-Наба’",
  "Ан-Нази’ат", "’Абаса", "Ат-Таквир", "Аль-Инфитар", "Аль-Мутаффифин", "Аль-Иншикак",
  "Аль-Бурудж", "Ат-Тарик", "Аль-А’ля", "Аль-Гашия", "Аль-Фаджр", "Аль-Баляд",
  "Аш-Шамс", "Аль-Лейль", "Ад-Духа", "Аль-Инширах", "Ат-Тин", "Аль-’Аляк",
  "Аль-Кадр", "Аль-Баййина", "Аз-Зальзаля", "Аль-’Адият", "Аль-Кари’а", "Ат-Такясур",
  "Аль-’Аср", "Аль-Хумаза", "Аль-Филь", "Курайш", "Аль-Ма’ун", "Аль-Каусар",
  "Аль-Кяфирун", "Ан-Наср", "Аль-Масад", "Аль-Ихляс", "Аль-Фаляк", "Ан-Нас",
];

/** اسم السورة باللغة المعروضة؛ يعيد "" إن خرج عن المدى. */
export const surahNameIn = (n: number, locale: Locale): string => (locale === "ar" ? surahName(n) : (locale === "en" ? EN : RU)[n] ?? "");
