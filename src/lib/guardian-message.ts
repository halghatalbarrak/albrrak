import { guardianMessageText as T } from "@/i18n/ar/guardian-message";
import { toLatinDigits } from "./digits";
import { fill, num } from "./ui-format";

// رسالة وليّ الأمر الجاهزة بحسب السبب. نصٌّ يُعرض للتعديل ثم يُفتح في واتساب؛ ولا يُرسل شيءٌ من المنصّة.

export type GuardianMessageReason = "ABSENT" | "NO_HIFZ";
export interface GuardianMessageFor { reason: GuardianMessageReason; name: string; circleName: string; days: number; female: boolean }

const daysText = (n: number): string =>
  n === 1 ? T.oneDay : n === 2 ? T.twoDays : fill(n <= 10 ? T.fewDays : T.manyDays, { n: num(n, "ar") });

export function guardianMessage(m: GuardianMessageFor): string {
  return toLatinDigits(fill(T[m.female ? (`${m.reason}_F` as const) : m.reason], {
    name: m.name, days: daysText(m.days), circle: /^حلق/.test(m.circleName) ? m.circleName : fill(T.circle, { name: m.circleName }),
  }));
}

/** phone: دوليٌّ بلا «+» (phoneForWhatsapp). */
export const whatsappLink = (phone: string, text: string): string => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
