// أيقونة الثمرة بلا صورة: من تصنيفها، وإلّا من اسمها. أشياء وحدها، بلا ذوات أرواح.
const KINDS = {
  book: /كتاب|كتب|قصص|قصة|مصحف|book|книг/i,
  pencil: /قرطاس|قلم|أقلام|دفتر|ألوان|رسم|حقيب|station|pen|канц|руч/i,
  ball: /رياض|كرة|sport|ball|спорт|мяч/i,
  bike: /دراج|سكوتر|bike|scooter|велос/i,
  game: /لعب|ألعاب|لعبة|تركيب|ليقو|toy|game|puzzle|игр/i,
  watch: /ساعة|ساعات|watch|часы/i,
  device: /إلكترون|الكترون|سماع|جهاز|كاميرا|electro|headphone|электр/i,
  shirt: /ملابس|ثوب|شماغ|قميص|لباس|cloth|shirt|одеж/i,
  cup: /حلو|طعام|مشروب|عصير|شوكولا|وجب|snack|food|sweet|еда|слад/i,
  card: /بطاق|قسيم|رصيد|شراء|card|voucher|карт|купон/i,
  tent: /رحل|مخيم|نزه|trip|camp|поезд/i,
  medal: /وسام|ميدال|درع|كأس|شهاد|medal|cup|trophy|медал/i,
} as const;
export type FruitKind = keyof typeof KINDS | "gift";

const kindIn = (text: string | null | undefined): FruitKind | null =>
  (text && (Object.keys(KINDS) as (keyof typeof KINDS)[]).find((k) => KINDS[k].test(text))) || null;

export const fruitKind = (category: string | null | undefined, name: string): FruitKind => kindIn(category) ?? kindIn(name) ?? "gift";
