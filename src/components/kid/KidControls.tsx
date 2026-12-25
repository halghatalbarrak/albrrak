"use client";

import { useCallback, useState } from "react";
import { Modal } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { forgetSession } from "@/lib/browser-session";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { useFormat } from "@/i18n/useFormat";
import { bothCalendars, clock, fill, num } from "@/lib/ui-format";
import { makkahDayDate } from "@/lib/makkah-day";
import type { KidOverview } from "@/server/kid-mode";
import { CodeInput } from "./CodeInput";
import s from "./kid.module.css";

const post = (body: object) => apiFetch("/api/guardian/kid", { method: "POST", body }).catch(() => null);

/** زرّا الابن: «وضع الطالب» على هذا الجهاز، و«ربط جهاز» له. */
export function KidButtons({ studentId, name }: { studentId: string; name: string }) {
  const t = useT("kid"), tm = useT("mushaf");
  const locale = useLocale();
  const [open, setOpen] = useState<"mode" | "link" | null>(null);
  const [info, setInfo] = useState<KidOverview | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; qr: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const show = async (which: "mode" | "link") => {
    setOpen(which); setCode(""); setError(null); setLink(null); setCopied(false); setInfo(null);
    const res = await apiFetch("/api/guardian/kid").catch(() => null);
    if (res?.ok) setInfo((await res.json()) as KidOverview); else setError(t("failed"));
  };
  const had = open === "mode" ? info?.hasCode : info?.children.find((x) => x.studentId === studentId)?.hasCode;
  const ready = !!info && !busy && (code.length === 4 || (!!had && !code));

  const go = async () => {
    setBusy(true); setError(null);
    const session = open === "mode" ? (await supabaseBrowser().auth.getSession()).data.session : null;
    const res = await post({ action: open === "mode" ? "enter" : "link", studentId, ...(code ? { code } : {}), ...(session ? { session: { access_token: session.access_token, refresh_token: session.refresh_token } } : {}) });
    const j = (await res?.json().catch(() => null)) as { error?: string; url: string; qr: string; expiresAt: string } | null | undefined;
    setBusy(false);
    if (!res?.ok || !j) { setError((locale === "ar" && j?.error) || t("failed")); return; }
    if (open === "link") { setLink(j); return; }
    await forgetSession();
    window.location.replace("/kid");
  };

  return (
    <div className={s.pair}>
      <button type="button" className={m.btn} data-testid="kid-mode" onClick={() => void show("mode")}>{t("mode")}</button>
      <button type="button" className={m.btn} data-testid="kid-link" onClick={() => void show("link")}>{t("device")}</button>
      <Modal open={!!open} onClose={() => setOpen(null)} title={fill(t(open === "link" ? "linkTitle" : "modeTitle"), { name })} footer={(
        <>
          {!link && <button type="button" className={`${m.btnPrimary} ${s.tap}`} disabled={!ready} onClick={() => void go()}>{t(open === "link" ? "makeLink" : "start")}</button>}
          <button type="button" className={`${m.btn} ${s.tap}`} onClick={() => setOpen(null)}>{t(link ? "close" : "cancel")}</button>
        </>
      )}>
        <p className={s.text}>{t(open === "link" ? "linkText" : "modeText")}</p>
        {link ? (
          <div className={s.qr}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={link.qr} alt={t("device")} width={240} height={240} />
            <button type="button" className={`${m.btn} ${s.tap}`} onClick={() => void navigator.clipboard.writeText(link.url).then(() => setCopied(true), () => setError(link.url))}>{t(copied ? "copied" : "copy")}</button>
            <p className={s.hint}>{fill(t("until"), { time: clock(link.expiresAt, locale) })}</p>
          </div>
        ) : (
          <>
            <CodeInput label={open === "link" ? fill(t("childCode"), { name }) : t("exitCode")} value={code} onChange={setCode} />
            <p className={s.hint}>{[open === "link" ? t("childCodeHint") : "", had ? t("keepCode") : ""].filter(Boolean).join(" ")}</p>
          </>
        )}
        {error && <p role="alert" className={m.error}>{error}{!info && !link && <> <button type="button" className={m.btn} onClick={() => void show(open!)}>{tm("retry")}</button></>}</p>}
      </Modal>
    </div>
  );
}

/** أجهزة الأبناء: آخر استعمال، وما راجعه كلّ ابنٍ بنفسه، والفصل. تُجلب عند فتحها. */
export function KidDevices({ names }: { names: Record<string, string> }) {
  const { surahName } = useFormat();
  const t = useT("kid"), tm = useT("mushaf");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const [data, setData] = useState<KidOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [ask, setAsk] = useState<string | null>(null);
  const load = useCallback(async () => {
    setFailed(false);
    const res = await apiFetch("/api/guardian/kid").catch(() => null);
    if (res?.ok) setData((await res.json()) as KidOverview); else setFailed(true);
  }, []);
  const cut = async (id: string) => {
    if (ask !== id) { setAsk(id); return; }
    setAsk(null);
    if ((await post({ action: "end", deviceId: id }))?.ok) void load(); else setFailed(true);
  };
  const when = (iso: string) => `${bothCalendars(makkahDayDate(new Date(iso)), locale)} ${clock(iso, locale)}`;
  return (
    <details className={s.fold} data-testid="kid-devices" onToggle={(e) => { if (e.currentTarget.open) void load(); }}>
      <summary>{t("devices")}</summary>
      {failed && <p role="alert" className={m.error}>{t("failed")} <button type="button" className={m.btn} onClick={() => void load()}>{tm("retry")}</button></p>}
      {data && (
        <>
          {data.devices.length === 0 && <p className={s.hint}>{t("noDevices")}</p>}
          <ul className={s.list}>{data.devices.map((d) => (
            <li key={d.id} data-testid="kid-device">
              <div>
                <b>{t(`kind${d.kind}`)} · <bdi>{d.label}</bdi></b>
                {d.children.map((x) => <span key={x.studentId} className={s.hint}>{x.name}: {x.lastUsedAt ? fill(t("lastUse"), { date: when(x.lastUsedAt) }) : t("never")}</span>)}
              </div>
              <button type="button" className={`${m.btn} ${s.tap}`} onClick={() => void cut(d.id)}>{t(ask === d.id ? "cutAsk" : "cut")}</button>
            </li>
          ))}</ul>
          {data.children.map((x) => (
            <section key={x.studentId}>
              <h3 className={s.small}>{t("reviewed")}: {names[x.studentId]}</h3>
              {x.reviews.length === 0 ? <p className={s.hint}>{t("reviewedNone")}</p> : (
                <ul className={s.lines}>{x.reviews.map((r, i) => <li key={i}>{fill(tm(r.word ? "wordOf" : "ayahOf"), { surah: surahName(r.surah), ayah: n(r.ayah), word: n(r.word) })} · {bothCalendars(r.on, locale)}</li>)}</ul>
              )}
            </section>
          ))}
        </>
      )}
    </details>
  );
}
