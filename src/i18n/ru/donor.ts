import type { donorAr } from "@/i18n/ar/donor";

export const donorRu: Record<keyof typeof donorAr, string> = {
  pageTitle: "Страница жертвователя",
  pageSubtitle: "Общие показатели без личных данных",
  cardStudents: "Действующие ученики",
  cardCircles: "Действующие кружки",
  cardAttendance30: "Посещаемость (30 дней)",
  cardMastered30: "Усвоенные занятия по заучиванию (30 дней)",
  cardKhatm: "Ученики, завершившие заучивание Корана",
  trendTitle: "Динамика по месяцам",
  trendColMonth: "Месяц",
  trendColAttendance: "Записи посещаемости",
  trendColPresent: "Присутствовали",
  trendColSessions: "Занятия",
  trendColRate: "Доля посещаемости",
  noData: "Данных нет",
  loading: "Загрузка…",
  errLoad: "Не удалось загрузить статистику",
  unit_students: "уч.",
  unit_circles: "круж.",
  unit_sessions: "зан.",
};
