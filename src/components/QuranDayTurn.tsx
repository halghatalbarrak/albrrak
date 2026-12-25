"use client";

import { useEffect } from "react";
import type { MyTurn } from "@/server/quran-day-live";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { fill, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useSegmentText } from "./useSegmentText";
import s from "./quran-day-mine.module.css";

const LIVE_MS = 5_000, IDLE_MS = 60_000;

/** اليوم القرآنيّ عند الحافظ: رقم اللوحة التي يذهب إليها الآن، أو دوره في الانتظار. */
export function QuranDayTurn() {
  const t = useT("listeners");
  const locale = useLocale();
  const segment = useSegmentText();
  const { data, retry } = useLoad<{ turn: MyTurn | null }>("/api/muddakir/quran-day/mine?turn=1");
  const turn = data?.turn;
  const every = turn && !turn.finished ? LIVE_MS : IDLE_MS;
  useEffect(() => {
    const wake = () => { if (document.visibilityState === "visible") retry(); };
    const timer = setInterval(wake, every);
    document.addEventListener("visibilitychange", wake);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", wake); };
  }, [every, retry]);
  if (!turn) return null;
  return (
    <section className={`${c.card} ${s.turn}`} role="status" data-testid="my-turn" data-now={!!turn.now}>
      <h2>{t("dayTitle")}</h2>
      {turn.now ? <><p>{t("goTo")}</p><output>{num(turn.now.board, locale)}</output><p><b>{turn.now.listener}</b><br />{segment(turn.now.juzs)}</p></>
        : turn.finished ? <p>{t("meFinished")}</p>
        : <p>{t("meWaiting")}{turn.launched && turn.ahead !== null && <><br />{turn.ahead ? fill(t("meAhead"), { n: num(turn.ahead, locale) }) : t("meNext")}</>}</p>}
    </section>
  );
}
