import type { Locale } from "@/lib/locale";
import type { MasteryLimits } from "@/lib/points";
import { fill, num } from "@/lib/ui-format";
import type { ReportsKey } from "./ar/reports";
import { counted } from "./plural";

export type MasteryLevel = "excellent" | "pass" | "fail";
export const MASTERY_LEVELS: readonly MasteryLevel[] = ["excellent", "pass", "fail"];

/** شرح المستوى بحدوده من إعدادات النقاط: «خطآن فأقل في الجزء». `t` من نصوص `reports`، واسم المستوى `t(level)`. */
export function levelNote(level: MasteryLevel, { excellent, pass }: MasteryLimits, t: (k: ReportsKey) => string, locale: Locale): string {
  if (level === "excellent") return fill(t("noteExcellent"), { x: counted(excellent, "mistake", locale) });
  if (level === "pass") return fill(t("notePass"), { a: locale === "ar" ? counted(excellent, "mistakeOver", locale) : num(excellent, locale), b: counted(pass, "mistakeUpTo", locale) });
  return fill(t("noteFail"), { x: counted(pass, "mistakeOver", locale) });
}
