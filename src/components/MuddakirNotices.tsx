"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import type { Notice, NoticeKind } from "@/server/muddakir-notice";
import c from "@/components/ui/manage.module.css";
import { useDataText } from "@/i18n/useDataText";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { trackKey } from "@/lib/muddakir-track-key";
import { bothCalendars, fill, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";

const API = "/api/muddakir/notices";
const EVERY_MS = 60_000;
const ABSENCE = "/admin/muddakir/absence";
/** صفحة العمل المطلوب، لما يُنتظر فيه عمل. */
const WORK: Partial<Record<NoticeKind, string>> = { TRACK_REQUESTED: "/admin/muddakir/requests", DEPUTY_SET: "/admin/muddakir/deputies", HASAD_RESTORED: ABSENCE, HASAD_MISSED: ABSENCE, PLEDGE_SIGNED: ABSENCE, MEETING_STOPPED: ABSENCE, MEETING_PLEDGED: ABSENCE, MEETING_DUE: ABSENCE };

/** إشعارات مُدَّكِر في أيّ صفحة، إلى أن يضغط «علمت». لا يعطّل الصفحة إن تعذّر. */
export function MuddakirNotices({ activeHref }: { activeHref?: string }) {
  const t = useT("muddakirNotices"), tm = useT("muddakir"), td = useDataText();
  const locale = useLocale();
  const { data, retry } = useLoad<{ notices?: Notice[] }>(API);
  const [gone, setGone] = useState<string[]>([]);
  useEffect(() => {
    const wake = () => { if (document.visibilityState === "visible") retry(); };
    const timer = setInterval(wake, EVERY_MS);
    document.addEventListener("visibilitychange", wake);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", wake); };
  }, [retry]);
  const seen = (id: string) => {
    setGone((g) => [...g, id]);
    void apiFetch(API, { method: "PATCH", body: { id } }).catch(() => {});
  };
  const text = (r: Notice) => {
    const key = (r.name && r.kind.startsWith("TRACK_") && r.kind !== "TRACK_REQUESTED" ? `of_${r.kind}` : r.kind) as Parameters<typeof t>[0];
    return fill(t(key), { name: td(r.name ?? ""), track: r.track ? tm(trackKey(r.track)) : "", date: r.day ? bothCalendars(r.day, locale) : "", until: r.until ? bothCalendars(r.until, locale) : "", n: num(r.count ?? 0, locale), by: td(r.by ?? ""), from: td(r.from ?? ""), to: td(r.to ?? "") });
  };
  return (data?.notices ?? []).filter((r) => !gone.includes(r.id)).map((r) => {
    const href = WORK[r.kind];
    return (
      <div key={r.id} className={`${c.note} no-print`} role="status" data-testid="muddakir-notice" data-kind={r.kind} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <span style={{ flex: "1 1 220px", overflowWrap: "anywhere" }}>{text(r)}{r.reason && <><br />{fill(t("because"), { text: td(r.reason) })}</>}</span>
        <span className={c.acts}>
          {href && href !== activeHref && <Link className={c.btn} href={href} onClick={() => seen(r.id)}>{t("open")}</Link>}
          <button type="button" className={c.btn} onClick={() => seen(r.id)}>{t("seen")}</button>
        </span>
      </div>
    );
  });
}
