import type { KhatmKey } from "../ar/khatm";

export const khatmRu: Record<KhatmKey, string> = {
  NO_TRACK: "Программа ещё не назначена",
  INSUFFICIENT_DATA: "Недостаточно данных для расчёта даты",
  COMPLETE: "Хатма завершена ✓",
  noHolidays: "Ежегодные каникулы не учтены",
  holidaysThrough: "Каникулы учтены до: {date}",
};
