import type { programsAr } from "@/i18n/ar/programs";

export const programsRu: Record<keyof typeof programsAr, string> = {
  crumbHome: "Главная",
  crumbAdmin: "Управление",
  crumbProgramSettings: "Настройки программы",
  errForbidden: "Нет доступа. Настройки программ доступны куратору и руководителю.",
  errLoadSettings: "Не удалось загрузить настройки.",
  errSave: "Не удалось сохранить.",
  okSaved: "Настройки сохранены.",
  titlePrefix: "Настройки: ",
  loading: "Загрузка…",
  intro: "Когда ученик заканчивает эту программу, на следующий день он автоматически переходит в следующую, на дорожку по умолчанию. Без настройки перехода нет, и куратор получает уведомление.",
  fieldNextProgram: "Следующая программа (после выпуска)",
  optionNoTransition: "— Без перехода —",
  fieldDefaultTrack: "Дорожка по умолчанию для перешедших (начинают с суры «Аль-Фатиха»)",
  saveNextFirst: "Сначала сохраните следующую программу, затем выберите дорожку.",
  optionNoTrack: "— Без дорожки —",
  saveBtn: "Сохранить настройки",
};
