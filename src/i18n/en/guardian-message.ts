import type { GuardianMessageKey } from "../ar/guardian-message";

export const guardianMessageEn: Record<GuardianMessageKey, string> = {
  button: "Message guardian",
  buttonF: "Message guardian",
  title: "Message to {name}'s guardian",
  label: "Message text (you can edit it)",
  note: "WhatsApp opens with the message ready. Nothing is sent until you press send there.",
  call: "Call",
  callName: "Call guardian: {name}",
  callWho: "Who do you want to call?",
  noRelation: "Guardian",
  open: "Open WhatsApp",
  cancel: "Cancel",
  noPhone: "No guardian phone number",
  noGuardian: "No linked guardian",
  addPhone: "Add number",
  link: "Link guardian",
};
