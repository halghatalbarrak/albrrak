"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { LiveStage, Thumb } from "@/components/display/Stage";
import { AppShell, Badge, Button, Card, SectionTitle, Skeleton, sp, ui } from "@/components/ui";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { SHOWS, type Show, type ShowWindow } from "@/lib/display-auto";
import { makkahDayDate } from "@/lib/makkah-day";
import { clock, fill, weekday } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import { useSlotName } from "./slot-name";
import s from "./display.module.css";

const liveLoad = () => apiFetch("/api/admin/display/preview?what=NOW");

interface Today {
  serverNowMs: number;
  next: { show: Show | null; atMs: number } | null;
  now: { show: Show | null; untilMs: number };
  images: { images: { url: string }[]; slot: string | null };
  today: ShowWindow[];
}

// شاشة المسجد (بند ١٠): أربع شاشاتٍ ثابتة برابطٍ واحد. تُستعرض كلّها، وتُضبط الافتراضيّة وحدها.
export default function DisplayAdminPage() {
  const tp = useT("pages");
  const t = useT("display");
  const locale = useLocale();
  const slotName = useSlotName();
  const { me } = useMe();
  const [today, setToday] = useState<Today | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error" | "unauth">("loading");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [link, setLink] = useState<string | null>(null);

  // المعروض السابق يبقى أثناء التحديث وعند تعذّره.
  const load = useCallback(async () => {
    setStatus("loading");
    const res = await apiFetch("/api/admin/display").catch(() => null);
    if (!res?.ok) { setStatus(res && (res.status === 401 || res.status === 403) ? "unauth" : "error"); return; }
    setToday((await res.json()) as Today); setStatus("ready");
  }, []);
  useEffect(() => { void load(); }, [load]);
  // الاسم يتبدّل مع الشاشة عند حدّ العرض، بساعة الخادم.
  const left = today ? today.now.untilMs - today.serverNowMs : 0;
  useEffect(() => {
    if (!left) return;
    const timer = setTimeout(() => void load(), Math.min(2 ** 31 - 1, Math.max(5_000, left + 1000)));
    return () => clearTimeout(timer);
  }, [left, today, load]);

  const copyLink = async () => {
    const res = await apiFetch("/api/admin/display", { method: "POST", body: {} }).catch(() => null);
    const j = (await res?.json().catch(() => ({}))) as { token?: string; error?: string } | undefined;
    if (!res?.ok || !j?.token) { setMsg({ text: j?.error ?? t("copyFailed"), bad: true }); return; }
    const url = `${window.location.origin}/display/${j.token}`;
    setLink(url); // يظهر أيضاً: ليُكتب على التلفاز، ولمن لا يسمح متصفّحه بالنسخ
    await navigator.clipboard.writeText(url).then(() => setMsg({ text: t("copied") }), () => setMsg(null));
  };

  if (status === "unauth")
    return <main style={{ background: ui.color.bg, minHeight: "100dvh", fontFamily: ui.font, color: ui.color.text, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: sp(3) }}><p>{t("needLogin")}</p><a href="/login" style={{ color: ui.color.primary, fontWeight: 600 }}>{t("loginLink")}</a></main>;

  const time = (ms: number) => clock(new Date(ms).toISOString(), locale);
  const on = today ? today.now.show ?? "IMAGES" : null;
  // «اليوم» بلا اسم، وما بعده باسم يومه.
  const at = (ms: number) => { const d = makkahDayDate(new Date(ms)); return d === makkahDayDate(new Date(today!.serverNowMs)) ? time(ms) : `${weekday(d, locale)} ${time(ms)}`; };
  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff ?? []} userName={me?.name} activeHref="/admin/display"
      title={t("adminTitle")} crumbs={[{ label: tp("home"), href: "/" }, { label: tp("administration") }, { label: t("adminTitle") }]}>
      <div className={s.page}>
        {status === "error" && (
          <div role="alert" className={s.row} style={{ color: ui.color.danger }}>
            <span>{t("loadFailed")}</span>
            <Button variant="ghost" className={s.tap} onClick={() => void load()}>{t("retry")}</Button>
          </div>
        )}
        {!today && status === "loading" && <div aria-busy="true"><Skeleton height={260} /></div>}
        {today && on && (
          <>
            <section>
              <div className={s.liveHead}>
                <span className={s.live}>{t("live")}</span>
                <strong className={s.nowTitle} data-testid="now">{t(`show${on}`)}</strong>
                {today.next && <span data-testid="next">{fill(t("nextIs"), { p0: t(`show${today.next.show ?? "IMAGES"}`), p1: at(today.next.atMs) })}</span>}
              </div>
              <LiveStage load={liveLoad} label={t("enlarge")} close={t("close")} />
              <p style={{ margin: `${sp(2)} 0 0`, color: ui.color.muted, fontSize: ui.text.xs }}>{t("liveHint")}</p>
            </section>

            <section>
              <SectionTitle>{t("fourTitle")}</SectionTitle>
              <p style={{ margin: `0 0 ${sp(2)}`, color: ui.color.muted, fontSize: ui.text.xs }}>{t("scheduleHint")}</p>
              <Card style={{ padding: 0 }}>
                {([...SHOWS, "IMAGES"] as const).map((show) => {
                  const w = today.today.find((x) => x.show === show);
                  return (
                    <div key={show} className={s.slot} data-on={on === show || undefined}>
                      <Thumb what={show} />
                      <div style={{ flex: "1 1 150px", minWidth: 0 }}>
                        <strong>{t(`show${show}`)}</strong>{on === show && <> <Badge tone="success">{t("nowBadge")}</Badge></>}
                        <div style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{t(`when${show}`)}</div>
                        {w && <div style={{ fontSize: ui.text.xs, fontWeight: 600 }}>{fill(t("todayTimes"), { p0: time(w.startMs), p1: time(w.endMs) })}</div>}
                        {show === "IMAGES" && <div style={{ fontSize: ui.text.xs, fontWeight: 600 }}>{today.images.slot ? fill(t("imagesNow"), { p0: slotName(today.images.slot), p1: today.images.images.length }) : t("noImagesYet")}</div>}
                      </div>
                      <div className={s.small}>
                        {show === "IMAGES" && <Link href="/admin/display/images" className={s.link} data-main>{t("settings")}</Link>}
                        <Link href={`/admin/display/preview?what=${show}`} className={s.link} aria-label={`${t("preview")}: ${t(`show${show}`)}`}>{t("preview")}</Link>
                      </div>
                    </div>
                  );
                })}
              </Card>
            </section>

            <Card style={{ padding: sp(4), display: "flex", flexDirection: "column", gap: sp(2) }}>
              <strong>{t("tvLink")}</strong>
              <p style={{ margin: 0, color: ui.color.muted, fontSize: ui.text.xs }}>{t("tvLinkHint")}</p>
              {link && <code dir="ltr" style={{ wordBreak: "break-all" }}>{link}</code>}
              <div><Button className={s.tap} onClick={() => void copyLink()}>{t("copyScreenLink")}</Button></div>
              {msg && <p role="status" className={s.msg} style={{ color: msg.bad ? ui.color.danger : ui.color.success }}>{msg.text}</p>}
            </Card>
          </>
        )}
      </div>
    </AppShell>
  );
}
