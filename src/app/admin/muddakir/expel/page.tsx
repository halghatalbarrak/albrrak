"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { AppShell } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { normalizeArabic } from "@/lib/normalize-arabic";
import { fill, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";
import type { ExpelPreview } from "@/server/muddakir-expel";
import s from "./expel.module.css";

/** فصل حافظ: التعليق المؤقت أوّلاً، ثمّ ما سيُحذف وعدده، ثمّ كتابة اسمه. الخادم يقصرها على إدارة المنصّة. */
export default function ExpelPage() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => { setId(new URLSearchParams(window.location.search).get("hafiz") ?? ""); }, []);
  const { me } = useMe(), t = useT("expel");
  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name} activeHref="/admin/muddakir" noHero title={t("title")} crumbs={[{ label: t("crumb") }]}>
      <div className={s.page}>{id !== null && <Expel id={id} />}</div>
    </AppShell>
  );
}

function Expel({ id }: { id: string }) {
  const t = useT("expel"), locale = useLocale();
  const n = (x: number) => num(x, locale);
  const { data, state, retry } = useLoad<ExpelPreview>(`/api/muddakir/expel?hafiz=${encodeURIComponent(id)}`);
  const [final, setFinal] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState<"pause" | "expel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [done, setDone] = useState<{ accountDeleted: boolean } | null>(null);
  const back = <Link className={c.btn} href="/admin/muddakir">{t("back")}</Link>;

  if (done) return (
    <>
      <p role="status" className={c.note}><b>{t("done")}</b><br />{t(done.accountDeleted ? "doneAccount" : "doneKept")}</p>
      {back}
    </>
  );
  if (state === "failed" && !data) return <><p role="alert" className={c.error}>{t("loadFailed")}</p><button type="button" className={c.btn} onClick={retry}>{t("retry")}</button>{back}</>;
  if (!data) return <p>…</p>;

  const send = async (kind: "pause" | "expel", url: string, body: object): Promise<unknown> => {
    setBusy(kind); setError(null);
    const res = await apiFetch(url, { method: "POST", body }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { error?: string; key?: string } | null | undefined;
    setBusy(null);
    if (res?.ok) return json ?? {};
    setError(json?.error ?? t("failed"));
    if (json?.key === "expelChanged") { setTyped(""); retry(); }
    return null;
  };
  const pause = async () => { if (await send("pause", "/api/muddakir", { action: "pause", studentId: id })) { setPaused(true); retry(); } };
  const expel = async () => {
    const r = await send("expel", "/api/muddakir/expel", { studentId: id, name: typed, account: data.keep.length === 0 });
    if (r) setDone(r as { accountDeleted: boolean });
  };
  const list = (rows: ExpelPreview["program"]) => (
    <ul className={s.list}>{rows.map((r) => <li key={r.group}><span>{t(`g_${r.group}`)}</span><b>{fill(t("records"), { n: n(r.count) })}</b></li>)}</ul>
  );

  return (
    <>
      <h2 className={s.name}>{data.name}</h2>
      {error && <p role="alert" className={c.error}>{error}</p>}
      {paused && <p role="status" className={c.note}>{fill(t("pauseDone"), { name: data.name })}</p>}

      <section className={c.card} data-testid="pause-first">
        <h2>{t("pauseTitle")}</h2>
        <p>{t(data.paused ? "pausedNow" : "pauseText")}</p>
        {!data.paused && <button type="button" className={`${c.btnPrimary} ${s.wide}`} disabled={!!busy} onClick={() => void pause()}>{t("pauseBtn")}</button>}
      </section>
      {back}
      {!final && <button type="button" className={s.quiet} onClick={() => setFinal(true)}>{t("showFinal")}</button>}

      {final && (
        <>
          <h2>{t("finalTitle")}</h2>
          <p className={c.error}>{t("finalWarn")}</p>
          <section className={c.card} data-testid="doomed-program"><h2>{t("programTitle")}</h2>{list(data.program)}</section>
          <section className={c.card} data-testid="doomed-account">
            <h2>{t("accountTitle")}</h2>
            {data.keep.length ? <><p>{t("accountStays")}</p><ul className={s.why}>{data.keep.map((k) => <li key={k}>{t(`keep${k}`)}</li>)}</ul></> : <><p>{t("accountGone")}</p>{list(data.account)}</>}
          </section>
          <section className={c.card}>
            <h2>{t("othersTitle")}</h2>
            <p>{t("othersText")}</p>
            {data.listeningTo > 0 && <p>{fill(t("listeningTo"), { n: n(data.listeningTo) })}</p>}
            {data.undelivered > 0 && <p>{fill(t("undelivered"), { n: n(data.undelivered) })}</p>}
          </section>
          <form className={c.card} onSubmit={(e) => { e.preventDefault(); void expel(); }}>
            <label className={c.field}>
              {fill(t("typeName"), { name: data.name })}
              <input type="text" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </label>
            {error && <p role="alert" className={c.error}>{error}</p>}
            <button type="submit" className={`${c.btnDanger} ${s.wide}`} disabled={!!busy || state === "loading" || normalizeArabic(typed) !== normalizeArabic(data.name)}>{t(busy === "expel" ? "working" : "confirm")}</button>
            <button type="button" className={`${c.btn} ${s.wide}`} disabled={!!busy} onClick={() => { setFinal(false); setTyped(""); }}>{t("cancel")}</button>
          </form>
        </>
      )}
    </>
  );
}
