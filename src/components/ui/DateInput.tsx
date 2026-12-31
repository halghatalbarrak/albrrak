"use client";

import type { InputHTMLAttributes } from "react";

import { useT } from "@/i18n/useT";
import s from "./date-input.module.css";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value"> & { type?: "date" | "datetime-local"; value: string };

/**
 * حقل التاريخ في الموقع كلّه. كتابة المتصفّح فيه تنقلب مع العربيّة في الجوال، فيُعرض فوقه نصّنا مرتّباً، ويبقى
 * اختيار اليوم من نافذة الجهاز نفسها. وعلى الحاسوب يُكتب فيه كما هو.
 */
export function DateInput({ type = "date", value, className, style, ...rest }: Props) {
  const t = useT("appshell");
  const [day = "", time = ""] = value.split("T");
  const [y, m, d] = day.split("-");
  return (
    <span className={s.wrap} style={style?.width ? { width: style.width } : undefined}>
      <input {...rest} type={type} value={value} className={`${s.input} ${className ?? ""}`} style={style} />
      <span className={s.text} aria-hidden="true" data-date-text>{d ? <bdi dir="ltr">{`${d}/${m}/${y}`}{time && ` ${time}`}</bdi> : <span className={s.empty}>{t("dateOrder")}</span>}</span>
    </span>
  );
}
