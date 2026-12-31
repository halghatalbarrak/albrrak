import { pledgeAr } from "@/i18n/ar/pledge";
import { pledgeEn } from "@/i18n/en/pledge";
import { pledgeRu } from "@/i18n/ru/pledge";
import type { Locale } from "@/lib/locale";
import { fill } from "@/lib/ui-format";

export const PLEDGE_KINDS = ["HASAD", "MEETING"] as const;
export type PledgeKind = (typeof PLEDGE_KINDS)[number];

/** نصّ التعهّد كما يوقّعه الحافظ، بلغته. ما يُحفظ هو ما عُرض. */
export const pledgeText = (kind: PledgeKind, name: string, locale: Locale): string =>
  fill((locale === "en" ? pledgeEn : locale === "ru" ? pledgeRu : pledgeAr)[`text_${kind}`], { name });
