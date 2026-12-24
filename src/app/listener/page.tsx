"use client";

import type { ListenerHafiz } from "@/server/muddakir-listeners";
import { AppShell, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { surahName } from "@/lib/surah-names";
import { fill, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";

/** شاشة المسمّع: المسندون إليه، بالاسم والمحفوظ وحدهما. */
export default function ListenerPage() {
  const { me } = useMe();
  const t = useT("listeners");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const { data, state, retry } = useLoad<{ hafiz: ListenerHafiz[] }>("/api/listener");
  const range = (m: ListenerHafiz["memorized"][number]) => {
    const pages = m.from === m.to ? fill(t("pageOne"), { from: n(m.from) }) : fill(t("range"), { from: n(m.from), to: n(m.to) });
    const from = surahName(m.fromSurah), to = surahName(m.toSurah);
    return `${from === to ? fill(t("surahOne"), { from }) : fill(t("surahs"), { from, to })} (${pages})`;
  };

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/listener" title={t("mineTitle")}>
      {me && !me.isListener ? <p role="alert" className={c.error}>{t("notListener")}</p>
        : state === "failed" ? <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>
        : !data ? <Skeleton height={240} />
        : data.hafiz.length === 0 ? <p className={c.empty}>{t("mineNone")}</p> : (
          <div className={c.form}>
            {data.hafiz.map((h, i) => (
              <article key={i} className={c.card} data-testid="listener-hafiz">
                <b style={{ fontSize: 17, overflowWrap: "anywhere" }}>{h.name}</b>
                <span className={c.sub}>{h.pages ? fill(t("pages"), { n: n(h.pages) }) : t("noPages")}</span>
                {h.memorized.map((m) => <span key={m.from} style={{ fontSize: 15 }}>{range(m)}</span>)}
              </article>
            ))}
          </div>
        )}
    </AppShell>
  );
}
