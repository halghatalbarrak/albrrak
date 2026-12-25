import type { activateAr } from "@/i18n/ar/activate";

export const activateRu: Record<keyof typeof activateAr, string> = {
  titleReset: "Смена пароля",
  titleActivate: "Активация учётной записи",
  checking: "Проверка…",
  noToken: "В ссылке нет кода.",
  invalidLink: "Недействительная ссылка.",
  doneMsg: "Пароль установлен. Теперь можно войти.",
  goLogin: "Перейти ко входу",
  readyHint: "Придумайте новый пароль (не меньше восьми знаков).",
  fieldPassword: "Пароль",
  fieldPasswordConfirm: "Повторите пароль",
  saveAndLogin: "Сохранить и войти",
  pwShow: "Показать пароль",
  pwHide: "Скрыть пароль",
  errPasswordShort: "Пароль должен быть не короче восьми знаков.",
  errPasswordMismatch: "Пароли не совпадают.",
  errSave: "Не удалось установить пароль.",
};
