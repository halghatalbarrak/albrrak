import type { GuardianMessageKey } from "../ar/guardian-message";

export const guardianMessageRu: Record<GuardianMessageKey, string> = {
  button: "Написать опекуну",
  buttonF: "Написать опекуну",
  title: "Сообщение опекуну: {name}",
  label: "Текст сообщения (можно изменить)",
  note: "WhatsApp откроется с готовым текстом. Ничего не отправится, пока вы сами не нажмёте «Отправить».",
  call: "Позвонить",
  callName: "Позвонить опекуну: {name}",
  callWho: "Кому позвонить?",
  noRelation: "Опекун",
  open: "Открыть WhatsApp",
  cancel: "Отмена",
  noPhone: "Нет номера опекуна",
  noGuardian: "Опекун не привязан",
  addPhone: "Добавить номер",
  link: "Привязать опекуна",
};
