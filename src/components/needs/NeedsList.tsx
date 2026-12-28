"use client";

import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import type { NeedRow } from "@/server/needs";
import { ContactButton } from "./ContactButton";
import s from "./needs.module.css";

/** احتياجات الحلقات المفتوحة وزرّ التواصل: لوليّ الأمر والمانح. */
export function NeedsList() {
  const t = useT("needs"), locale = useLocale(), td = useDataText();
  const { data, state, retry } = useLoad<{ needs: NeedRow[] }>("/api/needs");
  return (
    <div className={s.list} data-testid="needs">
      {state === "failed" && !data && <p role="alert" className={s.empty}>{t("loadFailed")} <button type="button" className={s.retry} onClick={retry}>{t("retry")}</button></p>}
      {data?.needs.length === 0 && <p className={s.empty}>{t("empty")}</p>}
      {data && data.needs.length > 0 && (
        <ul>
          {data.needs.map((n) => (
            <li key={n.id}>
              <b className={s.count}>{num(n.count, locale)}</b>
              <div><h3>{td(n.title)}</h3>{n.description && <p>{td(n.description)}</p>}</div>
            </li>
          ))}
        </ul>
      )}
      <ContactButton />
    </div>
  );
}
