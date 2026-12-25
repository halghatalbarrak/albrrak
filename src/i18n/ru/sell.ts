import type { sellAr } from "@/i18n/ar/sell";

export const sellRu: Record<keyof typeof sellAr, string> = {
  scanHint: "Отсканируйте код камерой или введите запасной номер.",
  scanWithCamera: "Сканировать камерой",
  stopCamera: "Остановить камеру",
  search: "Найти",
  student: "Ученик",
  cancelOtherStudent: "Отмена / другой ученик",
  chooseFruit: "Выберите плод",
  insufficientBalance: "Баллов не хватает",
  noFruitsNow: "Сейчас доступных плодов нет.",
  deliver: "Выдать и списать {n} баллов",
  after: "Баланс после: {n} баллов",
};
