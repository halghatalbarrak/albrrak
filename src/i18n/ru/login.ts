import type { loginAr } from "@/i18n/ar/login";

export const loginRu: Record<keyof typeof loginAr, string> = {
  brand: "Кружки шейха Мухаммада аль-Баррака",
  title: "Вход",
  fieldPhone: "Мобильный телефон",
  fieldPassword: "Пароль",
  pwShow: "Показать пароль",
  pwHide: "Скрыть пароль",
  submitting: "Входим…",
  submit: "Войти",
  resuming: "Открываем вашу страницу…",
  offline: "Нет подключения к интернету. Страница откроется, когда связь вернётся.",
  retry: "Повторить",
  applyLink: "Нет учётной записи? Подайте заявку на зачисление",
  errSignIn: "Не удалось войти. Проверьте номер и пароль.",
  errConnect: "Не удалось связаться с сервером входа.",
};
