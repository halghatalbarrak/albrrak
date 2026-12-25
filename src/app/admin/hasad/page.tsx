"use client";

import { useDataText } from "@/i18n/useDataText";
import { useCallback, useEffect, useState } from "react";
import { RESTART_OPTIONS, type HasadKind } from "@/lib/hasad-rating";
import type { HasadAutoRow, HasadOverview, HasadStageRow } from "@/server/hasad-overview";
import { AppShell, SectionBanner, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { fill, hijriDayMonth, num } from "@/lib/ui-format";
import { useListPlace } from "@/lib/useListPlace";
import { useMe } from "@/lib/useMe";
import { AutoEventSelect, SettingsDialog } from "./_Settings";
import { Draw } from "./_Draw";
import { Session, type SessionFace, type SessionResult } from "./_Session";
import s from "./hasad.module.css";

const MODES: { key: HasadKind; icon: string }[] = [{ key: "AUTO", icon: "⟳" }, { key: "STAGE", icon: "◆" }, { key: "DRAW", icon: "◎" }];

interface Open { kind: HasadKind; studentId?: string; name: string; scope: string; faces: SessionFace[]; submit: (r: SessionResult) => Promise<Response> }

const plain = (e: SessionResult["errors"][number]) => ({ pageNo: e.pageNo, errorType: e.errorType, surah: e.surah, ayah: e.ayah, word: e.word });
const plainHes = (h: SessionResult["hesitations"][number]) => ({ faceNo: h.faceNo, surah: h.surah, ayah: h.ayah, word: h.word });

/** الحصاد (§١٤): ثلاثة أوضاع، وشاشة جلسةٍ واحدة، وقرارٌ إلزاميّ. */
export default function HasadPage() {
  const td = useDataText();
  const { me } = useMe();
  const t = useT("hasad");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const [data, setData] = useState<HasadOverview | null>(null);
  const [failed, setFailed] = useState<"auth" | "load" | null>(null);
  const [mode, setMode] = useState<HasadKind>("AUTO");
  const [open, setOpen] = useState<Open | null>(null);
  useListPlace(!!open);
  const [settings, setSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch("/api/hasad/overview").catch(() => null);
    if (res?.status === 401 || res?.status === 403) { setFailed("auth"); return; }
    if (!res?.ok) { setFailed("load"); return; }
    setFailed(null);
    setData((await res.json()) as HasadOverview);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const m = MODES.find((x) => x.key === new URLSearchParams(window.location.search).get("mode"));
    if (m) setMode(m.key);
  }, []);

  const message = async (res: Response | null) => ((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? t("failed");

  /** يفتح الجلسة بعد جلب أوجهها. */
  const begin = async (url: string, toFaces: (body: unknown) => SessionFace[], rest: Omit<Open, "faces">) => {
    setBusy(true); setError(null); setSaved(null);
    const res = await apiFetch(url).catch(() => null);
    setBusy(false);
    if (!res?.ok) { setError(await message(res)); return; }
    const faces = toFaces(await res.json());
    if (faces.length === 0) { setError(t("noFaces")); return; }
    setOpen({ ...rest, faces });
  };
  const single = (b: unknown) => (b as { pages: number[] }).pages.map((page) => ({ page, group: 0, label: "" }));
  const body = (r: SessionResult) => ({ errors: r.errors.map(plain), hesitations: r.hesitations.map(plainHes), decision: r.decision, restartFrom: r.restartFrom });

  const startAuto = (r: HasadAutoRow) => void begin(`/api/hasad/faces/${r.stageId}`, single, {
    kind: "AUTO", studentId: r.studentId, name: r.name, scope: `${r.circle} · ${td(r.stageLabel)}`,
    submit: (x) => apiFetch(`/api/students/${r.studentId}/hasad`, { method: "POST", body: { stageId: r.stageId, ...body(x) } }),
  });

  const startStage = (r: HasadStageRow) => {
    let ids: string[] = [];
    void begin(`/api/stage-exams/faces?studentId=${r.studentId}&mainStageId=${r.mainStageId}`, (b) => {
      const { hizbs } = b as { hizbs: { stageId: string; label: string; pages: number[] }[] };
      ids = hizbs.map((h) => h.stageId);
      return hizbs.flatMap((h, group) => h.pages.map((page) => ({ page, group, label: td(h.label) })));
    }, {
      kind: "STAGE", studentId: r.studentId, name: r.name, scope: `${r.circle} · ${td(r.label)}`,
      submit: (x) => apiFetch(`/api/students/${r.studentId}/stage-exam`, {
        method: "POST",
        body: {
          mainStageId: r.mainStageId, startedOn: makkahDayDate(new Date()), decision: x.decision, restartFrom: x.restartFrom,
          hizbs: ids.map((stageId, g) => ({
            stageId, errors: x.errors.filter((e) => e.group === g).map(plain),
            hesitations: x.hesitations.filter((h) => h.group === g).map(plainHes),
          })),
        },
      }),
    });
  };

  const startDraw = (lotId: string, studentId: string, name: string, circle: string) => void begin(`/api/hasad/draw/${lotId}`, single, {
    kind: "DRAW", studentId, name, scope: circle, submit: (x) => apiFetch(`/api/hasad/draw/${lotId}`, { method: "POST", body: body(x) }),
  });

  const defer = async (r: HasadStageRow) => {
    setBusy(true); setError(null);
    const res = await apiFetch("/api/stage-exams/defer", { method: "POST", body: { studentId: r.studentId, mainStageId: r.mainStageId } }).catch(() => null);
    setBusy(false);
    if (res?.ok) await load(); else setError(await message(res));
  };

  const today = makkahDayDate(new Date());
  const waited = (iso: string) => Math.round((Date.parse(today) - Date.parse(makkahDayDate(new Date(iso)))) / 86_400_000);
  const count: Record<HasadKind, number> = { AUTO: data?.auto.length ?? 0, STAGE: data?.stage.filter((r) => r.state === "READY").length ?? 0, DRAW: 0 };

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/hasad" title={t("title")} crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("title") }]}>
      {failed === "auth" && <p className={c.error}>{t("noPermission")}</p>}
      {failed === "load" && <p className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={() => void load()}>{t("retry")}</button></p>}
      {!data && !failed && <Skeleton height={320} />}
      {data && open && (
        <Session {...open} settings={data.settings} restartOptions={RESTART_OPTIONS[open.kind]} onClose={() => setOpen(null)}
          onSaved={() => { setSaved(fill(t("saved"), { name: open.name })); setOpen(null); void load(); }} />
      )}
      {data && !open && (
        <>
          <SectionBanner section="hasad" title={t("title")} description={t("intro")} />
          {error && <p className={c.error} role="alert">{error}</p>}
          {saved && <p className={c.note} role="status" style={{ marginBottom: 12 }}>{saved}</p>}
          <div className={s.modes}>
            {MODES.map((m) => (
              <button key={m.key} type="button" className={s.mode} aria-pressed={mode === m.key} onClick={() => setMode(m.key)}>
                <i aria-hidden>{m.icon}</i>
                <span><b>{t(`mode${m.key}`)}{count[m.key] > 0 && <em>{n(count[m.key])}</em>}</b><small>{t(`mode${m.key}hint`)}</small></span>
              </button>
            ))}
          </div>

          {mode === "AUTO" && (
            <section className={s.card}>
              <div className={s.top}>
                <h2>{t("autoTitle")}</h2>
                <div className={s.inline}>
                  <span className={s.note}>{t("autoWhen")}</span>
                  <AutoEventSelect settings={data.settings} editable={data.isManager} onSaved={(x) => setData({ ...data, settings: x })} />
                  {data.isManager && <button type="button" className={c.btn} onClick={() => setSettings(true)}>⚙ {t("settings")}</button>}
                </div>
              </div>
              <p className={s.note}>{t("autoNote")}</p>
              {data.auto.length === 0 && <p className={c.empty}>{t("autoEmpty")}</p>}
              {data.auto.map((r) => {
                const days = waited(r.readyAt);
                return (
                  <div key={`${r.studentId}-${r.stageId}`} className={s.row}>
                    <span className={s.av} aria-hidden>{r.name.trim()[0]}</span>
                    <div><b>{r.name}</b><small>{r.circle} · {fill(t("completed"), { label: td(r.stageLabel) })}</small></div>
                    <span className={`${s.pill} ${days > 0 ? s.wait : s.good}`}>{days > 0 ? fill(t("dueSince"), { n: n(days) }) : t("dueToday")}</span>
                    {r.canStart
                      ? <button type="button" className={`${c.btn} ${s.go}`} disabled={busy} onClick={() => startAuto(r)}>{t("start")}</button>
                      : <span className={s.note}>{t("neutralOnly")}</span>}
                  </div>
                );
              })}
            </section>
          )}

          {mode === "STAGE" && (
            <section className={s.card}>
              <div className={s.top}><h2>{t("stageTitle")}</h2></div>
              <p className={s.note}>{t("stageNote")}</p>
              {data.stage.length === 0 && <p className={c.empty}>{t("stageEmpty")}</p>}
              {data.stage.map((r) => (
                <div key={`${r.studentId}-${r.mainStageId}`} className={s.row}>
                  <span className={s.av} aria-hidden>{r.name.trim()[0]}</span>
                  <div><b>{r.name}</b><small>{r.circle} · {fill(t("completed"), { label: td(r.label) })}</small></div>
                  <span className={`${s.pill} ${r.state === "READY" ? s.good : s.wait}`}>{fill(t(`state${r.state}`), { date: r.endsOn ? hijriDayMonth(r.endsOn, locale) : "" })}</span>
                  {r.canStart ? <button type="button" className={`${c.btn} ${s.go}`} disabled={busy} onClick={() => startStage(r)}>{t("startStage")}</button>
                    : r.canDefer ? <button type="button" className={c.btn} disabled={busy} onClick={() => void defer(r)}>{t("defer")}</button>
                    : <span className={s.note}>{t("notYet")}</span>}
                </div>
              ))}
            </section>
          )}

          {mode === "DRAW" && <Draw circles={data.circles} isManager={data.isManager} busy={busy} onStart={startDraw} />}

          {mode !== "DRAW" && (
            <section className={s.card}>
              <div className={s.top}><h2>{t("recentTitle")}</h2></div>
              {data.recent.length === 0 && <p className={s.note}>{t("recentEmpty")}</p>}
              {data.recent.map((r) => (
                <div key={r.id} className={s.row} data-testid="recent">
                  <span className={s.av} aria-hidden>{r.name.trim()[0]}</span>
                  <div><b>{r.name}</b><small>{r.circle} · {td(r.label)} · {hijriDayMonth(makkahDayDate(new Date(r.at)), locale)}</small></div>
                  <span className={`${s.pill} ${r.rank === "FAIL" ? s.bad : s.good}`}>{t(`g${r.rank}`)}</span>
                  <span className={s.note}>{r.decision && t(`d${r.decision}`)}</span>
                </div>
              ))}
            </section>
          )}
          <SettingsDialog open={settings} settings={data.settings} onClose={() => setSettings(false)} onSaved={(x) => { setData({ ...data, settings: x }); setSettings(false); }} />
        </>
      )}
    </AppShell>
  );
}
