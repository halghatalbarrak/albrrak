"use client";

import type { ListenerHafiz } from "@/server/muddakir-listeners";
import { useState } from "react";
import { AppShell, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { foldHizb, isClosed } from "@/lib/muddakir";
import { useFormat } from "@/i18n/useFormat";
import { fill, num } from "@/lib/ui-format";
import { useListPlace, useOpenInUrl } from "@/lib/useListPlace";
import { useMe } from "@/lib/useMe";
import { Session } from "./_Session";
import s from "./listener.module.css";
import { useQuranDay } from "./useQuranDay";

/** شاشة المسمّع: المسندون إليه بالاسم والمحفوظ وحدهما، وتسميعهم حين يُفتح اليوم القرآنيّ. */
export default function ListenerPage() {
  const { surahName } = useFormat();
  const { me } = useMe();
  const t = useT("listeners");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const { view, failed, load, emit, act, events, unsent, lost } = useQuranDay();
  const { id, open, close } = useOpenInUrl("hafiz");
  const [error, setError] = useState<string | null>(null);
  const live = view?.live;
  const onBoard = live?.turnId ? view?.hafiz[0] : undefined;
  const run = async (action: Parameters<typeof act>[0]) => setError(await act(action));
  const chosen = view?.dayId && !live ? view.hafiz.find((h) => h.id === id && h.hizbs?.length) : undefined;
  useListPlace(!!chosen);
  const range = (m: ListenerHafiz["memorized"][number]) => {
    const pages = m.from === m.to ? fill(t("pageOne"), { from: n(m.from) }) : fill(t("range"), { from: n(m.from), to: n(m.to) });
    const from = surahName(m.fromSurah), to = surahName(m.toSurah);
    return `${from === to ? fill(t("surahOne"), { from }) : fill(t("surahs"), { from, to })} (${pages})`;
  };

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/listener" title={t("mineTitle")}>
      {me && !me.isListener ? <p role="alert" className={c.error}>{t("notListener")}</p>
        : !view ? (failed ? <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={() => void load()}>{t("retry")}</button></p> : <Skeleton height={240} />)
        : (
          <div className={c.form}>
            {lost > 0 && <p role="alert" className={c.error}>{fill(t("lost"), { n: n(lost) })}</p>}
            {(view.dayId || unsent > 0) && <p className={s.save} role="status" data-testid="save-state" style={{ margin: 0 }}>{unsent ? fill(t("unsent"), { n: n(unsent) }) : t("saved")}</p>}
            {live && (
              <section className={`${c.card} ${s.board}`} data-testid="my-board">
                <div><span>{t("myBoard")}</span><b>{live.number ? n(live.number) : "—"}</b></div>
                {live.status !== "OFF" && <button type="button" className={c.btn} onClick={() => void run(live.status === "PAUSED" ? "back" : "break")}>{t(live.status === "PAUSED" ? "endBreak" : onBoard ? "takeBreak" : "takeBreakNow")}</button>}
              </section>
            )}
            {error && <p role="alert" className={c.error}>{t(error as "failed")}</p>}
            {live ? (onBoard?.hizbs?.length
              ? <Session key={live.turnId} studentId={onBoard.id} name={onBoard.name} hizbs={onBoard.hizbs} events={events.get(onBoard.id) ?? []} emit={(...a) => emit(onBoard.id, ...a)} onFinish={() => run("finish")} />
              : <p className={c.note} role="status" data-testid="board-wait">{t(live.status === "OFF" ? "wNotMarked" : live.status === "PAUSED" ? "wBreak" : !live.launched ? "wNotLaunched" : live.paused ? "wPaused" : "wFree")}</p>
            ) : chosen ? <Session key={chosen.id} studentId={chosen.id} name={chosen.name} hizbs={chosen.hizbs!} events={events.get(chosen.id) ?? []} onClose={close} emit={(...a) => emit(chosen.id, ...a)} /> : (
              <>
                <p className={c.note}>{t(view.dayId ? "dayOpen" : "dayClosed")}</p>
                {view.hafiz.length === 0 && <p className={c.empty}>{t("mineNone")}</p>}
                {view.hafiz.map((h) => {
                  const body = <>
                    <b style={{ fontSize: 17, overflowWrap: "anywhere" }}>{h.name}</b>
                    <span className={c.sub}>{h.pages ? fill(t("pages"), { n: n(h.pages) }) : t("noPages")}</span>
                  </>;
                  if (!h.hizbs?.length) return <article key={h.id} className={c.card} data-testid="listener-hafiz">{body}{h.memorized.map((m) => <span key={m.from} style={{ fontSize: 15 }}>{range(m)}</span>)}</article>;
                  const done = h.hizbs.filter((z) => isClosed(foldHizb(events.get(h.id)!.filter((e) => e.hizb === z.hizb)).status)).length;
                  return <button key={h.id} type="button" className={`${c.card} ${s.pick}`} data-testid="listener-hafiz" onClick={() => { open(h.id); void load(); }}>{body}<span style={{ fontSize: 15 }}>{fill(t("progress"), { a: n(done), b: n(h.hizbs.length) })}</span></button>;
                })}
              </>
            )}
          </div>
        )}
    </AppShell>
  );
}
