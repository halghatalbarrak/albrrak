"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { StudentBaydar } from "@/components/baydar/StudentBaydar";
import { KhatmCard } from "@/components/Khatm";
import { CodeInput } from "@/components/kid/CodeInput";
import s from "@/components/kid/kid.module.css";
import { MistakeSpots } from "@/components/mushaf/MistakeSpots";
import { MushafButton } from "@/components/mushaf/MushafButton";
import { Modal, Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { forgetSession } from "@/lib/browser-session";
import type { AyahRange } from "@/lib/mushaf/marks";
import { player } from "@/lib/mushaf/player";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { useFormat } from "@/i18n/useFormat";
import { fill, num } from "@/lib/ui-format";
import type { KidScreenData } from "@/app/api/kid/route";

type State = "loading" | "ready" | "failed" | "ended" | "join";

/** شاشة الطالب المبسّطة: مصحفه وورده ومواضع أخطائه والاستماع. من جهازه، أو من حسابه. */
export default function KidPage() {
  const { surahName } = useFormat();
  const t = useT("kid"), tm = useT("mushaf");
  const locale = useLocale();
  const [data, setData] = useState<KidScreenData | null>(null);
  const [state, setState] = useState<State>("loading");
  const [link, setLink] = useState("");
  const [pick, setPick] = useState<{ studentId: string; name: string } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch("/api/kid").catch(() => null);
    if (res?.ok) { setData((await res.json()) as KidScreenData); setState("ready"); } else setState(res && res.status < 500 ? "ended" : "failed");
  }, []);
  useEffect(() => {
    const token = window.location.hash.slice(1);
    // الرمز لا يبقى في شريط العنوان ولا في السجلّ.
    if (token) { window.history.replaceState(null, "", "/kid"); setLink(token); setState("join"); } else void load();
  }, [load]);
  // الجهاز يُفصل من حساب وليّ الأمر: يُعرف عند العودة إلى الشاشة.
  useEffect(() => {
    const seen = () => { if (!document.hidden && state === "ready") void load(); };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [load, state]);

  const send = async (body: object): Promise<{ session?: { access_token: string; refresh_token: string } } | null> => {
    setBusy(true); setError(null);
    const res = await apiFetch("/api/kid", { method: "POST", body }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { error?: string; session?: { access_token: string; refresh_token: string } } | null | undefined;
    setBusy(false);
    if (res?.ok && j) return j;
    setCode("");
    setError((locale === "ar" && j?.error) || t("failed"));
    return null;
  };
  const join = async () => { if (await send({ action: "join", link })) { await forgetSession(); await load(); } };
  const open = async () => { if (await send({ action: "open", studentId: pick!.studentId, code })) { setPick(null); setCode(""); await load(); } };
  const swap = async () => { if (await send({ action: "close" })) await load(); };
  const exit = async () => {
    const done = await send({ action: "exit", code });
    if (!done?.session) return;
    // إن انتهت الجلسة المحفوظة فإلى صفحة الدخول.
    const { error: lost } = await supabaseBrowser().auth.setSession(done.session).catch(() => ({ error: true }));
    window.location.replace(lost ? "/login" : "/guardian");
  };

  const problem = error && <p role="alert" className={m.error}>{error}</p>;
  if (state === "loading") return <main className={s.page}><Skeleton height={64} /><Skeleton height={160} /></main>;
  if (state === "join") return (
    <main className={s.page}><div className={s.center}>
      <h1>{t("joinTitle")}</h1><p className={s.text}>{t("joinText")}</p>
      <button type="button" className={s.open} disabled={busy} onClick={() => void join()}>{t("join")}</button>{problem}
    </div></main>
  );
  if (state === "failed" || state === "ended" || !data) return (
    <main className={s.page}><div className={s.center}>
      <p>{t(state === "ended" ? "ended" : "loadFailed")}</p>
      {state === "ended" ? <Link className={`${m.btn} ${s.tap}`} href="/login">{t("login")}</Link> : <button type="button" className={`${m.btn} ${s.tap}`} onClick={() => void load()}>{t("retry")}</button>}
    </div></main>
  );
  if (!data.child) return (
    <main className={s.page}><div className={s.center}>
      <h1>{t("who")}</h1>
      {data.children.map((x) => <button key={x.studentId} type="button" className={s.open} onClick={() => { setPick(x); setCode(""); setError(null); }}>{x.name}</button>)}
      <Modal open={!!pick} onClose={() => setPick(null)} title={pick?.name ?? ""} footer={<button type="button" className={`${m.btnPrimary} ${s.tap}`} disabled={busy || code.length !== 4} onClick={() => void open()}>{t("open")}</button>}>
        <CodeInput label={t("code")} value={code} onChange={setCode} autoFocus />{problem}
      </Modal>
    </div></main>
  );

  const { child, mode } = data;
  const n = (x: number) => num(x, locale);
  const text = (r: AyahRange) => {
    const a = `${surahName(r.fromSurah)} ${n(r.fromAyah)}`;
    return r.fromSurah === r.toSurah ? `${a} — ${n(r.toAyah)}` : `${a} — ${surahName(r.toSurah)} ${n(r.toAyah)}`;
  };
  return (
    <main className={s.page} data-testid="kid-screen">
      <header className={s.bar}>
        <h1>{fill(t("hello"), { name: child.name })}</h1>
        {mode === "MODE" && <button type="button" className={`${m.btn} ${s.tap}`} data-testid="kid-exit" onClick={() => { setLeaving(true); setCode(""); setError(null); }}>{t("exit")}</button>}
        {mode === "SELF" && <Link className={`${m.btn} ${s.tap}`} href="/me">{t("back")}</Link>}
        {data.children.length > 1 && <button type="button" className={`${m.btn} ${s.tap}`} disabled={busy} onClick={() => void swap()}>{t("swap")}</button>}
      </header>
      {data.khatm && <KhatmCard khatm={data.khatm} />}
      <MushafButton label={t("myMushaf")} className={s.open} studentId={child.studentId} ranges={data.wards[0]?.ranges} />

      <h2>{t("ward")}</h2>
      {data.wards.length === 0 && <p className={s.hint}>{t(data.qaidah ? "qaidah" : "noWard")}</p>}
      {data.wards.map((w, i) => {
        const whole = { ...w.ranges.at(-1)!, fromSurah: w.ranges[0]!.fromSurah, fromAyah: w.ranges[0]!.fromAyah };
        return (
          <section key={i} className={s.card} data-testid={`kid-ward-${w.kind}`}>
            <b>{t(`k${w.kind}`)}</b>
            {w.ranges.map((r, j) => <p key={j}>{text(r)}</p>)}
            <div className={s.acts}>
              <MushafButton label={tm("title")} className={s.big} studentId={child.studentId} ranges={w.ranges} />
              <MushafButton label={tm("listen")} className={s.big} studentId={child.studentId} ranges={w.ranges} listen
                onOpen={() => { player.use(child.studentId); player.start(whole); }} />
            </div>
          </section>
        );
      })}
      <MistakeSpots key={child.studentId} studentId={child.studentId} mine />

      <h2>{t("baydar")}</h2>
      <StudentBaydar key={`b-${child.studentId}`} kid />

      <Modal open={leaving} onClose={() => setLeaving(false)} title={t("exitTitle")} footer={<button type="button" className={`${m.btnPrimary} ${s.tap}`} disabled={busy || code.length !== 4} onClick={() => void exit()}>{t("exit")}</button>}>
        <CodeInput label={t("exitCode")} value={code} onChange={setCode} autoFocus />
        <p className={s.hint}>{t("exitText")}</p>{problem}
      </Modal>
    </main>
  );
}
