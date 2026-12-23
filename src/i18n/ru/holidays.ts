import type { HolidaysKey } from "../ar/holidays";

export const holidaysRu: Record<HolidaysKey, string> = {
  title: "Ежегодные каникулы",
  crumbHome: "Главная",
  crumbAdmin: "Управление",
  intro: "Эти дни не учитываются в ожидаемой дате хатмы. Пятница и суббота исключены всегда, добавлять их не нужно.",
  name: "Название каникул",
  from: "С",
  to: "По",
  add: "Добавить",
  save: "Сохранить",
  cancel: "Отмена",
  edit: "Изменить",
  remove: "Удалить",
  confirmRemove: "Подтвердить удаление?",
  empty: "Каникулы ещё не внесены.",
  loadFailed: "Не удалось загрузить каникулы.",
  retry: "Повторить",
  failed: "Не выполнено. Повторите.",
  noPermission: "Эта страница для администрации.",
};
