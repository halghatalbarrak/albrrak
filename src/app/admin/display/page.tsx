"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { AppShell, Badge, Button, Card, Input, SectionTitle, Select, Skeleton, sp, ui } from "@/components/ui";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { SHOWS, type Show, type ShowWindow } from "@/lib/display-auto";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { clock, fill } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import { PrayerAdjustForm, SavedContent, type CircleItem, type Detail, type Program, type ScreenRow } from "./SavedContent";
import { useSlotName } from "./slot-name";
import s from "./display.module.css";

interface Today {
  now: { show: Show | null; untilMs: number };
  images: { images: { url: string }[]; slot: string | null; year: number | null };
  today: ShowWindow[]; holiday: string | null;
}
type Status = "loading" | "ready" | "error" | "unauth";

// الشاشة التحفيزيّة (بند ١٠): المعروض الآن، والجدول التلقائيّ، وصور المسجد، والإعدادات.
export default function DisplayAdminPage() {
  const tp = useT("pages");
  const t = useT("display");
  const { me } = useMe();
  const [screens, setScreens] = useState<ScreenRow[]>([]);
  const [deleted, setDeleted] = useState(0);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [picked, setPicked] = useState<string | null>(null);
  const [today, setToday] = useState<Today | "error" | null>(null);
  const [detail, setDetail] = useState<{ detail: Detail; circles: CircleItem[] } | null>(null);
  const [settings, setSettings] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [linkOnce, setLinkOnce] = useState<string | null>(null);

  const screen = screens.find((x) => x.id === picked) ?? screens.find((x) => x.kind === "MOSQUE") ?? screens[0] ?? null;
  const id = screen?.id ?? null, mosque = screen?.kind === "MOSQUE";

  // القائمة السابقة تبقى أثناء التحديث؛ و«لا شاشات» لا تُقال إلا بعد تحميلٍ ناجح.
  const load = useCallback(async () => {
    setStatus("loading");
    const res = await apiFetch("/api/admin/display").catch(() => null);
    if (!res?.ok) { setStatus(res && (res.status === 401 || res.status === 403) ? "unauth" : "error"); return; }
    const j = (await res.json()) as { screens: ScreenRow[]; programs: Program[]; deleted: number };
    setScreens(j.screens); setPrograms(j.programs); setDeleted(j.deleted); setStatus("ready");
  }, []);
  useEffect(() => { void load(); }, [load]);

  const loadToday = useCallback(async () => {
    if (!id || !mosque) return;
    const res = await apiFetch(`/api/admin/display/today?screenId=${id}`).catch(() => null);
    setToday(res?.ok ? ((await res.json()) as Today) : "error");
  }, [id, mosque]);
  useEffect(() => { setToday(null); void loadToday(); }, [loadToday]);

  // «على الشاشة الآن» يتبدّل مع الشاشة عند حدّ العرض.
  const until = today && today !== "error" ? today.now.untilMs : 0;
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(() => void loadToday(), Math.min(2 ** 31 - 1, Math.max(30_000, until - Date.now() + 1000)));
    return () => clearTimeout(timer);
  }, [until, loadToday]);

  const loadDetail = useCallback(async () => {
    if (!id) return;
    const [d, c] = await Promise.all([apiFetch(`/api/admin/display?screenId=${id}`), apiFetch("/api/admin/display?circles=1")]);
    if (d.ok && c.ok) setDetail({ detail: ((await d.json()) as { detail: Detail }).detail, circles: ((await c.json()) as { circles: CircleItem[] }).circles });
    else setMsg({ text: t("loadFailed"), bad: true });
  }, [id, t]);
  useEffect(() => { setDetail(null); setLinkOnce(null); if (settings) void loadDetail(); }, [settings, loadDetail]);

  const failed = async (res: Response | null, fallback: string) => setMsg({ text: ((await res?.json().catch(() => ({}))) as { error?: string } | undefined)?.error ?? fallback, bad: true });
  const refresh = async () => { await Promise.all([load(), loadToday(), settings ? loadDetail() : null]); };
  const act = async (body: Record<string, unknown>): Promise<Response | null> => {
    const res = await apiFetch("/api/admin/display", { method: "POST", body }).catch(() => null);
    if (!res?.ok) { await failed(res, tp("failed")); return null; }
    setMsg({ text: t("saved") });
    await refresh();
    return res;
  };
  const upload = async (file: File, extra: Record<string, string>) => {
    const { data: { session } } = await supabaseBrowser().auth.getSession();
    const form = new FormData();
    form.append("file", file);
    for (const [k, v] of Object.entries(extra)) form.append(k, v);
    const res = await fetch("/api/admin/display/upload", { method: "POST", body: form, headers: { authorization: `Bearer ${session?.access_token ?? ""}` } }).catch(() => null);
    if (!res?.ok) { await failed(res, tp("uploadFailed")); return; }
    setMsg({ text: t("saved") });
    await refresh();
  };
  const copyUrl = async (token: string) => {
    const url = `${window.location.origin}/display/${token}`;
    try { await navigator.clipboard.writeText(url); setMsg({ text: t("copied") }); }
    catch { setLinkOnce(url); }
  };
  const copyLink = async () => {
    const res = await apiFetch("/api/admin/display", { method: "POST", body: { action: "revealLink", screenId: id } }).catch(() => null);
    if (!res?.ok) { await failed(res, t("copyFailed")); return; }
    const j = (await res.json()) as { ok: boolean; token?: string; reason?: string };
    if (j.ok && j.token) await copyUrl(j.token);
    else setMsg({ text: t(j.reason === "keyMissing" ? "copyKeyMissing" : j.reason === "legacy" ? "renewForCopy" : "noLinkYet"), bad: true });
  };
  const issueLink = async () => {
    if (screen?.hasActiveToken && !window.confirm(t("renewQ"))) return;
    const res = await act({ action: "issueToken", screenId: id });
    if (res) setLinkOnce(`${window.location.origin}/display/${((await res.json()) as { token: string }).token}`);
  };

  if (status === "unauth")
    return <main style={{ background: ui.color.bg, minHeight: "100dvh", fontFamily: ui.font, color: ui.color.text, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: sp(3) }}><p>{t("needLogin")}</p><a href="/login" style={{ color: ui.color.primary, fontWeight: 600 }}>{t("loginLink")}</a></main>;

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff ?? []} userName={me?.name} activeHref="/admin/display"
      title={t("adminTitle")} crumbs={[{ label: tp("home"), href: "/" }, { label: tp("administration") }, { label: t("adminTitle") }]}>
      <div className={s.page}>
        {msg && <p role="status" className={s.msg} style={{ color: msg.bad ? ui.color.danger : ui.color.success }}>{msg.text}</p>}
        {status === "error" && (
          <div role="alert" className={s.row} style={{ color: ui.color.danger }}>
            <span>{t("loadFailed")}</span>
            <Button variant="ghost" className={s.tap} onClick={() => void load()}>{t("retry")}</Button>
          </div>
        )}
        {!screen && status === "loading" && <div aria-busy="true"><Skeleton height={160} /></div>}
        {!screen && status === "ready" && (
          <>
            <p style={{ color: ui.color.muted, margin: 0 }}>{t("noScreens")}{deleted > 0 && <>{" "}<Link href="/admin/trash" style={{ color: ui.color.primary, fontWeight: 600 }}>{t("inTrash")}</Link></>}</p>
            <NewScreen act={act} />
          </>
        )}

        {screens.length > 1 && (
          <div className={s.chips} role="group" aria-label={t("screens")}>
            {screens.map((x) => <button key={x.id} type="button" className={s.chip} aria-pressed={x.id === id} onClick={() => { setPicked(x.id); setSettings(false); }}>{x.nameAr}</button>)}
          </div>
        )}

        {screen && mosque && <MosqueToday id={screen.id} today={today} retry={() => void loadToday()} />}
        {screen && !mosque && <Card style={{ padding: sp(4) }}><strong>{screen.nameAr}</strong><p style={{ margin: `${sp(1)} 0 0`, color: ui.color.muted }}>{t("homeHint")}</p></Card>}

        {screen && (
          <div className={s.actions}>
            {screen.hasActiveToken ? <Button className={s.tap} onClick={() => void copyLink()}>{t("copyScreenLink")}</Button>
              : <Button className={s.tap} onClick={() => void issueLink()}>{t("genLink")}</Button>}
            <Button variant="ghost" className={s.tap} aria-expanded={settings} onClick={() => setSettings((v) => !v)}>{t("settings")}</Button>
          </div>
        )}
        {linkOnce && (
          <Card style={{ padding: sp(3) }}>
            <p style={{ margin: `0 0 ${sp(2)}`, fontWeight: 600 }}>{t("linkReady")}</p>
            <code dir="ltr" style={{ display: "block", wordBreak: "break-all", marginBottom: sp(2) }}>{linkOnce}</code>
            <Button variant="ghost" className={s.tap} onClick={() => void copyUrl(linkOnce.split("/").pop()!)}>{t("copy")}</Button>
          </Card>
        )}

        {screen && settings && (
          <Card style={{ padding: sp(4), display: "flex", flexDirection: "column", gap: sp(5) }}>
            <Group title={t("linkSection")}>
              <div className={s.actions}>
                <Button variant="ghost" className={s.tap} onClick={() => void issueLink()}>{screen.hasActiveToken ? t("renewLink") : t("genLink")}</Button>
                {screen.hasActiveToken && <Button variant="ghost" className={s.tap} style={{ color: ui.color.danger }} onClick={() => { if (window.confirm(t("revokeQ"))) void act({ action: "revokeToken", screenId: id }); }}>{t("revokeLink")}</Button>}
              </div>
            </Group>
            <Group title={t("background")}>
              <label className={s.file}>{mosque ? t("uploadMosqueBg") : t("uploadHomeBg")}
                <input type="file" accept="image/*,video/mp4" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f, { target: "background", screenKind: screen.kind }); }} />
              </label>
            </Group>
            {detail ? (
              <>
                <PrayerAdjustForm key={detail.detail.id} adjust={detail.detail.adjust} screenId={detail.detail.id} act={act} />
                <Group title={t("savedContent")}>
                  {mosque && <p style={{ margin: 0, color: ui.color.muted, fontSize: ui.text.xs }}>{t("savedHint")}</p>}
                  <SavedContent detail={detail.detail} circles={detail.circles} programs={programs} act={act} upload={upload} />
                </Group>
              </>
            ) : <Skeleton height={120} />}
            <Group title={t("newScreen")}><NewScreen act={act} /></Group>
            <Group title={t("deleteScreen")}>
              <div><Button variant="danger" className={s.tap} onClick={() => { if (window.confirm(fill(t("deleteScreenQ"), { p0: screen.nameAr }))) { setSettings(false); setPicked(null); void act({ action: "deleteScreen", screenId: id }); } }}>{t("deleteScreen")}</Button></div>
            </Group>
          </Card>
        )}
      </div>
    </AppShell>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section style={{ display: "flex", flexDirection: "column", gap: sp(2) }}><h3 style={{ margin: 0, fontSize: ui.text.base, fontWeight: 700 }}>{title}</h3>{children}</section>
);

const previewHref = (id: string, what: string) => `/admin/display/preview?screen=${id}&what=${what}`;

/** «على الشاشة الآن»، والجدول، وصور المسجد. */
function MosqueToday({ id, today, retry }: { id: string; today: Today | "error" | null; retry: () => void }) {
  const t = useT("display");
  const locale = useLocale();
  const slotName = useSlotName();
  if (today === "error") return <div role="alert" className={s.row} style={{ color: ui.color.danger }}><span>{t("todayFailed")}</span><Button variant="ghost" className={s.tap} onClick={retry}>{t("retry")}</Button></div>;
  if (!today) return <div aria-busy="true"><Skeleton height={220} /></div>;
  const time = (ms: number) => clock(new Date(ms).toISOString(), locale);
  const { now, images } = today;
  const on = now.show ?? "IMAGES";
  const thumb = images.images[0]?.url;
  const imagesLine = images.slot ? fill(t("imagesNow"), { p0: slotName(images.slot), p1: images.images.length }) : t(images.images.length ? "imagesSaved" : "noImagesYet");
  return (
    <>
      <Card style={{ padding: 0, overflow: "hidden" }}>
        <div className={s.now} style={!now.show && thumb ? { backgroundImage: `linear-gradient(rgba(20,10,40,.45),rgba(20,10,40,.75)),url('${thumb}')` } : undefined}>
          <span className={s.live}>{t("nowOnScreen")}</span>
          <strong className={s.nowTitle} data-testid="now">{t(`show${on}`)}</strong>
          <span>{fill(t("until"), { p0: time(now.untilMs) })}</span>
          <Link href={previewHref(id, "NOW")} className={s.nowBtn}>{t("preview")}</Link>
        </div>
      </Card>

      <section>
        <SectionTitle>{t("scheduleTitle")}</SectionTitle>
        <p style={{ margin: `0 0 ${sp(2)}`, color: ui.color.muted, fontSize: ui.text.xs }}>{today.holiday ? fill(t("holidayToday"), { p0: today.holiday }) : t("scheduleHint")}</p>
        <Card style={{ padding: 0 }}>
          {([...SHOWS, "IMAGES"] as const).map((show) => {
            const w = today.today.find((x) => x.show === show);
            return (
              <div key={show} className={s.slot} data-on={on === show || undefined}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <strong>{t(`show${show}`)}</strong>{on === show && <> <Badge tone="success">{t("nowBadge")}</Badge></>}
                  <div style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{t(`when${show}`)}</div>
                  {w && <div style={{ fontSize: ui.text.xs, fontWeight: 600 }}>{fill(t("todayTimes"), { p0: time(w.startMs), p1: time(w.endMs) })}</div>}
                </div>
                <Link href={previewHref(id, show)} className={s.link} aria-label={`${t("preview")}: ${t(`show${show}`)}`}>{t("preview")}</Link>
              </div>
            );
          })}
        </Card>
      </section>

      <Card style={{ padding: sp(4) }}>
        <div className={s.row} style={{ flexWrap: "nowrap" }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- صورةٌ من التخزين بأبعادٍ متغيّرة */}
          {thumb && <img src={thumb} alt="" className={s.thumb} />}
          <div style={{ flex: 1, minWidth: 0 }}><strong>{t("showIMAGES")}</strong><div style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{imagesLine}</div></div>
        </div>
        <Link href={`/admin/display/images?screen=${id}`} className={`${s.link} ${s.wide}`}>{t("imagesButton")}</Link>
      </Card>
    </>
  );
}

function NewScreen({ act }: { act: (body: Record<string, unknown>) => Promise<Response | null> }) {
  const tp = useT("pages");
  const t = useT("display");
  const [kind, setKind] = useState<"MOSQUE" | "HOME">("MOSQUE");
  const [nameAr, setNameAr] = useState("");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ id: string; name: string }[]>([]);
  const [son, setSon] = useState("");
  const search = async (q: string) => {
    setQuery(q); setSon("");
    if (q.trim().length < 2) { setFound([]); return; }
    const res = await apiFetch(`/api/admin/display?students=${encodeURIComponent(q)}`).catch(() => null);
    if (res?.ok) setFound(((await res.json()) as { students: { id: string; name: string }[] }).students);
  };
  const ready = nameAr.trim() && (kind === "MOSQUE" || son);
  const create = async () => {
    if (await act({ action: "createScreen", kind, nameAr, studentId: kind === "HOME" ? son : null })) { setNameAr(""); setSon(""); setQuery(""); setFound([]); }
  };
  return (
    <div className={s.row}>
      <Select value={kind} onChange={(e) => setKind(e.target.value as "MOSQUE" | "HOME")} style={{ width: "auto" }} aria-label={t("createScreen")}>
        <option value="MOSQUE">{t("kindMosque")}</option>
        <option value="HOME">{t("kindHome")}</option>
      </Select>
      <Input value={nameAr} onChange={(e) => setNameAr(e.target.value)} placeholder={t("screenName")} style={{ width: "auto", minWidth: 180 }} aria-label={t("screenName")} />
      {kind === "HOME" && <Input value={query} onChange={(e) => void search(e.target.value)} placeholder={t("searchStudent")} style={{ width: "auto", minWidth: 200 }} aria-label={t("searchStudent")} />}
      {kind === "HOME" && found.length > 0 && (
        <Select value={son} onChange={(e) => setSon(e.target.value)} style={{ width: "auto", minWidth: 200 }} aria-label={t("linkedSon")}>
          <option value="">— {t("linkedSon")} —</option>
          {found.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </Select>
      )}
      <Button variant="ghost" className={s.tap} disabled={!ready} title={ready ? undefined : tp("fillAll")} onClick={() => void create()}>{t("createScreen")}</Button>
    </div>
  );
}
