"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { AppShell, Button, Card, SectionTitle, Skeleton, sp, ui } from "@/components/ui";
import s from "@/app/admin/display/display.module.css";
import { useFormat } from "@/i18n/useFormat";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { heldPair, holdPair, pairFrom } from "@/lib/tv-pair";
import { clock, fill } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import type { HomeScreens } from "@/server/display/home";

// شاشة البيت: لوليّ الأمر وحده. يختار ابنه، فيعاين شاشته أو يربط بها تلفازه برمز QR.
export default function GuardianScreenPage() {
  const tp = useT("pages");
  const t = useT("homeScreen");
  const locale = useLocale();
  const { hijri } = useFormat();
  const { me } = useMe();
  const [data, setData] = useState<HomeScreens | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error" | "unauth">("loading");
  const [child, setChild] = useState<string | null>(null);
  const [pair, setPair] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const scanner = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch("/api/guardian/screen").catch(() => null);
    if (!res?.ok) { setState(res?.status === 401 ? "unauth" : "error"); return; }
    const j = (await res.json()) as HomeScreens;
    setData(j); setState("ready");
    setChild((c) => c ?? (j.children.length === 1 ? j.children[0]!.studentId : null));
  }, []);
  // رمز التلفاز من كاميرا الجوال يصل بعد # : يُحفظ ويُرفع من العنوان.
  useEffect(() => {
    const p = pairFrom(window.location.href);
    if (p) { holdPair(p); window.history.replaceState(window.history.state, "", window.location.pathname); }
    setPair(p ?? heldPair());
    void load();
  }, [load]);

  const stop = useCallback(async () => {
    const x = scanner.current; scanner.current = null; setScanning(false);
    if (x) try { await x.stop(); x.clear(); } catch { /* توقّفت الكاميرا قبلنا */ }
  }, []);
  useEffect(() => () => { void stop(); }, [stop]);
  const scan = async () => {
    setMsg(null); setScanning(true);
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const x = new Html5Qrcode("tv-reader");
      await x.start({ facingMode: "environment" }, { fps: 10, qrbox: 220 }, (text: string) => {
        const p = pairFrom(text);
        void stop();
        if (p) { holdPair(p); setPair(p); } else setMsg({ text: t("notTvCode"), bad: true });
      }, () => { /* إطارٌ بلا رمز */ });
      scanner.current = x;
    } catch { setScanning(false); setMsg({ text: t("cameraFailed"), bad: true }); }
  };

  const post = async (body: object, done: string) => {
    setBusy(true); setMsg(null);
    const res = await apiFetch("/api/guardian/screen", { method: "POST", body }).catch(() => null);
    setBusy(false);
    if (!res?.ok) { setMsg({ text: ((await res?.json().catch(() => ({}))) as { error?: string } | undefined)?.error ?? tp("failed"), bad: true }); if (!res || res.status >= 500) return; }
    else { setMsg({ text: done }); await load(); }
    if ("pair" in body) { holdPair(null); setPair(null); } // استُعمل أو انتهى
  };

  if (state === "unauth")
    return <main style={{ background: ui.color.bg, minHeight: "100dvh", fontFamily: ui.font, color: ui.color.text, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: sp(3), padding: sp(4), textAlign: "center" }}><p>{t("loginFirst")}</p><a href="/login" className={s.link} data-main>{t("login")}</a></main>;

  const name = data?.children.find((x) => x.studentId === child)?.name;
  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/guardian/screen" title={t("title")} crumbs={[{ label: tp("home"), href: "/" }, { label: t("title") }]}>
      <div className={s.page}>
        {state === "error" && !data && <div role="alert" className={s.row} style={{ color: ui.color.danger }}><span>{t("loadFailed")}</span><Button variant="ghost" className={s.tap} onClick={() => void load()}>{t("retry")}</Button></div>}
        {state === "loading" && <div aria-busy="true"><Skeleton height={200} /></div>}
        {data && !data.children.length && <p style={{ color: ui.color.muted }}>{t("noChildren")}</p>}
        {data && data.children.length > 0 && (
          <>
            <Card style={{ padding: sp(4), display: "flex", flexDirection: "column", gap: sp(3) }}>
              <p style={{ margin: 0, color: ui.color.muted }}>{t("intro")}</p>
              <div>
                <div className={s.lbl} style={{ marginBottom: sp(1) }}>{t("pickChild")}</div>
                <div className={s.small} role="radiogroup" aria-label={t("pickChild")}>
                  {data.children.map((x) => <button key={x.studentId} type="button" role="radio" aria-checked={x.studentId === child} className={s.chip} onClick={() => setChild(x.studentId)}>{x.name}</button>)}
                </div>
              </div>
              {pair ? (
                <div className={s.open} data-testid="pair">
                  <strong>{t("pairQ")}</strong>
                  <p style={{ margin: 0, color: ui.color.muted, fontSize: ui.text.xs }}>{t("pairWarn")}</p>
                  <div className={s.row}>
                    <Button className={s.tap} disabled={!child || busy} onClick={() => void post({ action: "link", studentId: child, pair }, t("linked"))}>{name ? fill(t("linkTo"), { p0: name }) : t("pickChild")}</Button>
                    <Button variant="ghost" className={s.tap} disabled={busy} onClick={() => { holdPair(null); setPair(null); }}>{t("cancel")}</Button>
                  </div>
                </div>
              ) : (
                <div className={s.row}>
                  {child && <Link href={`/guardian/screen/preview?child=${child}`} className={s.link}>{t("preview")}</Link>}
                  <Button className={s.tap} onClick={() => void (scanning ? stop() : scan())}>{t(scanning ? "stopCamera" : "scan")}</Button>
                </div>
              )}
              <div id="tv-reader" style={{ display: scanning ? "block" : "none", width: "100%", maxWidth: 320 }} />
              {msg && <p role="status" className={s.msg} style={{ color: msg.bad ? ui.color.danger : ui.color.success }}>{msg.text}</p>}
            </Card>

            {!pair && (
              <section>
                <SectionTitle>{t("howTitle")}</SectionTitle>
                <Card style={{ padding: sp(4) }}>
                  <ol style={{ margin: 0, paddingInlineStart: "1.3em", listStyle: "decimal", lineHeight: 2 }}>
                    <li>{t("how1")} <strong dir="ltr" style={{ wordBreak: "break-all" }}>{typeof window === "undefined" ? "" : `${window.location.host}/tv`}</strong></li>
                    <li>{t("how2")}</li><li>{t("how3")}</li>
                  </ol>
                </Card>
              </section>
            )}

            <section>
              <SectionTitle>{t("tvs")}</SectionTitle>
              <Card style={{ padding: 0 }}>
                {!data.tvs.length && <p style={{ margin: 0, padding: sp(4), color: ui.color.muted }}>{t("noTvs")}</p>}
                {data.tvs.map((x) => (
                  <div key={x.id} className={s.slot} data-testid="tv-row">
                    <div style={{ flex: "1 1 160px", minWidth: 0 }}>
                      <strong>{x.name}</strong>
                      <div style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{x.label !== "—" && <><bdi>{x.label}</bdi> · </>}{x.lastSeenAt ? fill(t("lastSeen"), { p0: `${hijri(makkahDayDate(new Date(x.lastSeenAt)))} ${clock(x.lastSeenAt, locale)}` }) : t("notSeen")}</div>
                    </div>
                    <Button variant="ghost" className={s.tap} disabled={busy} style={{ color: ui.color.danger }} onClick={() => { if (window.confirm(fill(t("unlinkQ"), { p0: x.name }))) void post({ action: "unlink", id: x.id }, t("unlinked")); }}>{t("unlink")}</Button>
                  </div>
                ))}
              </Card>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
