import type { KhatmKey } from "../ar/khatm";

export const khatmRu: Record<KhatmKey, string> = {
  title: "Ожидаемая хатма",
  short: "Хатма",
  remaining: "Осталось: {span}",
  due: "Срок наступил",
  AHEAD: "↑ Улучшение: завершит раньше на {span}",
  BEHIND: "↓ Отставание: срок сдвинулся на {span}",
  SAME: "= В своём темпе",
  NOT_ENOUGH: "Недостаточно данных для сравнения",
  done: "Выполнено: {pct}",
  unknown: "Пока не определено: {why}",
  NO_TRACK: "программа заучивания не начата",
  INSUFFICIENT_DATA: "записано меньше 10 дней",
  NO_PROGRESS: "слишком мало нового заучивания за последние 30 дней",
  PAUSED: "новое заучивание приостановлено для повторения",
  COMPLETE: "Хатма завершена ✓",
  failed: "Не удалось рассчитать срок",
  noHolidays: "Ежегодные каникулы не учтены",
  holidaysThrough: "Каникулы учтены до: {date}",
  messageLine: "Ожидаемая хатма, ин ша Аллах: {hijri} ({gregorian}). {remaining}",
  about: "около {span}",
};
