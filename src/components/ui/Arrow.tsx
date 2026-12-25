"use client";

import { useLocale } from "@/i18n/useT";
import { dirFor } from "@/lib/locale";

/** سهم «إلى الأمام» (أو `back` للرجوع) باتّجاه لغة القارئ: ← في العربية، و→ في غيرها. */
export function Arrow({ back = false }: { back?: boolean }) {
  return <span aria-hidden="true">{(dirFor(useLocale()) === "rtl") === back ? "→" : "←"}</span>;
}
