import type { maraqiAr } from "@/i18n/ar/maraqi";

export const maraqiRu: Record<keyof typeof maraqiAr, string> = {
  trackCompletedTeacher: "Дорожка пройдена. Переведите ученика на следующую",
  trackCompletedStudent: "Вы прошли свою дорожку. Да благословит вас Аллах 🎉",
  noTrackYet: "Дорожка ещё не назначена (проверка темпа)",
  heldForHasad: "Остановлено, пока не сдана «жатва»",
  heldAwaiting: "«Жатва» сдана. Ждём утверждения администрации",
  noTargetToday: "Сегодня задания нет.",
  memorize: "Заучить",
  repeatYesterdayPrefix: "Повторить вчерашний отрывок (не усвоен): ",
  consolidate: "Закрепить",
  noConsolidationYet: "Пока нечего закреплять",
  lastUnitsPrefix: "Последние: ",
  review: "Повторить",
  noReviewTodayHoliday: "Сегодня повторения нет (выходной)",
  noConsolidatedForReview: "Пока нет закреплённого для повторения",
  todaySharePrefix: "Доля на сегодня (сначала слабое): ",
};
