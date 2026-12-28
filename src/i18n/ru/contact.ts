// رقم التواصل على صور النشر.
import type { contactAr } from "../ar/contact";

export const contactRu: Record<keyof typeof contactAr, string> = {
  title: "Контактный номер",
  hint: "Показывается на картинках Программы «Жатва» для публикации. Оставьте поле пустым, чтобы скрыть его.",
  phone: "Телефон",
  save: "Сохранить",
  saved: "Номер сохранён.",
  failed: "Не удалось сохранить. Попробуйте ещё раз.",
  loadFailed: "Не удалось загрузить.",
  retry: "Повторить",
};
