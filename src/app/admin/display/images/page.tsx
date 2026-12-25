"use client";
/* eslint-disable @next/next/no-img-element -- صورٌ من التخزين بأبعادٍ متغيّرة */

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { AppShell, Badge, Button, Card, Input, Modal, SectionTitle, Select, Skeleton, sp, ui } from "@/components/ui";
import { useLocale, useT } from "@/i18n/useT";
import { useFormat } from "@/i18n/useFormat";
import { apiFetch } from "@/lib/api-fetch";
import { compressImage } from "@/lib/compress-image";
import { AD_SLOT, AUTO_SEASONS, DATED_SEASONS, DEFAULT_SLOT, MONTH_SLOTS, YEARS, isDated, isSpecial } from "@/lib/display-seasons";
import { PRAYERS } from "@/lib/display-schedule";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { fill, fullDate } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import { PRAYER_LABEL } from "../SavedContent";
import { useSlotName } from "../slot-name";
import s from "../display.module.css";

interface Img { id: string; year: number | null; slot: string; imageUrl: string | null; textAr: string | null; hidden: boolean; durationSec: number | null; prayers: string[]; everyN: number | null; startsOn: string | null; endsOn: string | null }
interface SeasonDate { season: string; nameAr: string | null; startsOn: string; endsOn: string }
interface Library {
  year: number; currentYear: number; hijriDay: string; adjust: number; view: { perView: number; durationSec: number };
  images: Img[]; dates: SeasonDate[]; shownSlot: string | null; shownYear: number | null; counts: Record<string, number>;
}
type Post = (body: Record<string, unknown>) => Promise<{ copied?: number } | null>;

const DURATIONS = [10, 20, 30, 60];
const MAX_PX = 2560, QUALITY = 0.86; // يكفي شاشةً كبيرة، ويبقى دون حدّ الرفع

// «الصور والمواسم» (بند ١٠): لكلّ عامٍ هجريّ شهوره ومواسمه وإعلاناته ومددها، والافتراضيّة مشتركة.
export default function DisplayImagesPage() {
  const tp = useT("pages");
  const t = useT("display");
  const locale = useLocale();
  const slotName = useSlotName();
  const { me } = useMe();
  const [year, setYear] = useState<number | null>(null);
  const [lib, setLib] = useState<Library | null>(null);
  const [failed, setFailed] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [screen, setScreen] = useState("");
  useEffect(() => { setScreen(new URLSearchParams(window.location.search).get("screen") ?? ""); }, []);

  const load = useCallback(async () => {
    const res = await apiFetch(`/api/admin/display/library${year === null ? "" : `?year=${year}`}`).catch(() => null);
    setFailed(!res?.ok);
    if (res?.ok) setLib((await res.json()) as Library);
  }, [year]);
  useEffect(() => { void load(); }, [load]);

  const post: Post = async (body) => {
    const res = await apiFetch("/api/admin/display/library", { method: "POST", body }).catch(() => null);
    const j = (await res?.json().catch(() => ({}))) as { error?: string; copied?: number } | undefined;
    if (!res?.ok) { setMsg({ text: j?.error ?? tp("failed"), bad: true }); return null; }
    setMsg({ text: t("saved") });
    await load();
    return j ?? {};
  };

  const upload = async (files: File[], slot: string) => {
    if (!lib) return;
    const { data: { session } } = await supabaseBrowser().auth.getSession();
    setMsg(null);
    let error: string | null = null;
    for (const [i, file] of files.entries()) {
      setBusy(fill(t("uploading"), { p0: i + 1, p1: files.length }));
      const form = new FormData();
      form.append("file", await compressImage(file, MAX_PX, QUALITY));
      form.append("target", "image"); form.append("slot", slot); form.append("year", String(lib.year));
      const res = await fetch("/api/admin/display/upload", { method: "POST", body: form, headers: { authorization: `Bearer ${session?.access_token ?? ""}` } }).catch(() => null);
      if (!res?.ok) { error = ((await res?.json().catch(() => ({}))) as { error?: string } | undefined)?.error ?? tp("uploadFailed"); break; }
    }
    setBusy(null);
    setMsg(error ? { text: error, bad: true } : { text: t("saved") });
    await load();
  };

  const of = (slot: string) => lib?.images.filter((i) => i.slot === slot) ?? [];
  const section = (slot: string) => {
    if (!lib) return null;
    const imgs = of(slot), date = lib.dates.find((d) => d.season === slot);
    const expanded = open === slot;
    const now = lib.shownSlot === slot && (slot === DEFAULT_SLOT || lib.year === lib.currentYear);
    return (
      <div key={slot} className={s.item}>
        <button type="button" className={s.acc} aria-expanded={expanded} onClick={() => setOpen(expanded ? null : slot)}>
          <span style={{ flex: 1, minWidth: 0 }}>
            <strong>{(isSpecial(slot) && date?.nameAr) || slotName(slot)}</strong>
            {(slot in HINT_SLOTS || isDated(slot)) && <span style={{ display: "block", color: ui.color.muted, fontSize: ui.text.xs }}>{isDated(slot) ? (date ? <Range from={date.startsOn} to={date.endsOn} /> : t("noDate")) : t(`hint${slot}`)}</span>}
          </span>
          {now && <Badge tone="success">{t("nowBadge")}</Badge>}
          <Badge tone={imgs.length ? "primary" : "neutral"}>{imgs.length}</Badge>
          <span aria-hidden>{expanded ? "−" : "+"}</span>
        </button>
        {expanded && (
          <div className={s.open}>
            {isDated(slot) && <DateForm key={`${lib.year}${date?.startsOn}${date?.endsOn}`} slot={slot} year={lib.year} date={date} post={post} />}
            <div className={s.row}>
              <Upload label={t("uploadImages")} busy={busy} onFiles={(f) => void upload(f, slot)} />
              {imgs.some((i) => !i.hidden) && screen && <Link className={s.link} href={`/admin/display/preview?screen=${screen}&what=${slot}&year=${slot === DEFAULT_SLOT ? "" : lib.year}`}>{t("preview")}</Link>}
            </div>
            <Images imgs={imgs} year={lib.year} post={post} base={lib.view.durationSec} />
          </div>
        )}
      </div>
    );
  };

  const earlier = lib ? YEARS.filter((y) => y < lib.year && lib.counts[y]) : [];
  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff ?? []} userName={me?.name} activeHref="/admin/display"
      title={t("imagesButton")} crumbs={[{ label: tp("home"), href: "/" }, { label: t("adminTitle"), href: "/admin/display" }, { label: t("imagesButton") }]}>
      <div className={s.page}>
        {failed && <div role="alert" className={s.row} style={{ color: ui.color.danger }}><span>{t("libraryFailed")}</span><Button variant="ghost" className={s.tap} onClick={() => void load()}>{t("retry")}</Button></div>}
        {!lib && !failed && <div aria-busy="true"><Skeleton height={260} /></div>}
        {lib && (
          <>
            <section>
              <div className={s.lbl} style={{ marginBottom: sp(1) }}>{t("hijriYear")}</div>
              <div className={s.chips} role="radiogroup" aria-label={t("hijriYear")}>
                {YEARS.map((y) => (
                  <button key={y} type="button" role="radio" aria-checked={y === lib.year} className={s.chip} onClick={() => { setYear(y); setMsg(null); }}
                    ref={y === lib.year ? (el) => { const box = el?.parentElement; if (el && box) box.scrollLeft += el.getBoundingClientRect().left - box.getBoundingClientRect().left - 60; } : undefined}>
                    {y}{y === lib.currentYear && ` · ${t("currentYear")}`}
                  </button>
                ))}
              </div>
              <Button variant="ghost" className={s.tap} style={{ marginTop: sp(2) }} disabled={!earlier.length} title={earlier.length ? undefined : t("copyNone")} onClick={() => setCopying(true)}>{t("copyYear")}</Button>
            </section>
            {msg && <p role="status" className={s.msg} style={{ color: msg.bad ? ui.color.danger : ui.color.success }}>{msg.text}</p>}

            <Card style={{ padding: sp(4), display: "flex", flexDirection: "column", gap: sp(4) }}>
              <Choice label={fill(t("perView"), { p0: lib.year })} value={lib.view.perView} options={[1, 2, 3].map((v) => ({ v, label: t(`perView${v}`) }))} onPick={(perView) => void post({ action: "setView", year: lib.year, ...lib.view, perView })} />
              <Choice label={t("imageDuration")} value={lib.view.durationSec} options={DURATIONS.map((v) => ({ v, label: t(`sec${v}`) }))} onPick={(durationSec) => void post({ action: "setView", year: lib.year, ...lib.view, durationSec })} />
              <Choice label={fill(t("hijriToday"), { p0: fullDate(lib.hijriDay, locale).hijri.replace(/^\S+ /, "") })} value={lib.adjust} options={[-1, 0, 1].map((v) => ({ v, label: t(v < 0 ? "adjustBack" : v > 0 ? "adjustForward" : "adjustNone") }))} onPick={(value) => void post({ action: "setHijriAdjust", value })} />
              <p style={{ margin: 0, color: ui.color.muted, fontSize: ui.text.xs }}>{t("priorityNote")}</p>
            </Card>

            <section><SectionTitle>{t("defaultTitle")}</SectionTitle><Card style={{ padding: 0 }}>{section(DEFAULT_SLOT)}</Card></section>
            <section><SectionTitle>{fill(t("seasonsTitle"), { p0: lib.year })}</SectionTitle><Card style={{ padding: 0 }}>{[...AUTO_SEASONS, ...DATED_SEASONS].map(section)}</Card></section>
            <section><SectionTitle>{fill(t("monthsTitle"), { p0: lib.year })}</SectionTitle><Card style={{ padding: 0 }}>{MONTH_SLOTS.map(section)}</Card></section>
            <section><SectionTitle>{fill(t("adsTitle"), { p0: lib.year })}</SectionTitle>
              <Card style={{ padding: sp(4), display: "flex", flexDirection: "column", gap: sp(3) }}>
                <AdForm year={lib.year} post={post} busy={busy} onFiles={(f) => void upload(f, AD_SLOT)} />
                <Images imgs={of(AD_SLOT)} year={lib.year} post={post} base={lib.view.durationSec} ads />
              </Card>
            </section>
          </>
        )}
      </div>
      {lib && <CopyModal open={copying} onClose={() => setCopying(false)} to={lib.year} years={earlier} counts={lib.counts} post={post} done={(n) => setMsg({ text: fill(t("copiedImages"), { p0: n }) })} />}
    </AppShell>
  );
}

/** مواسم التاريخ: لها شرحٌ قصيرٌ بأيّامها. */
const HINT_SLOTS: Record<string, true> = Object.fromEntries([DEFAULT_SLOT, ...AUTO_SEASONS].map((k) => [k, true as const]));

function Range({ from, to }: { from: string; to: string }) {
  const { hijri } = useFormat();
  return <>{hijri(from)}{from !== to && <> – {hijri(to)}</>}</>;
}

function Choice({ label, value, options, onPick }: { label: string; value: number; options: { v: number; label: string }[]; onPick: (v: number) => void }) {
  return (
    <div role="radiogroup" aria-label={label}>
      <div className={s.lbl} style={{ marginBottom: sp(1) }}>{label}</div>
      <div className={s.small}>{options.map((o) => <button key={o.v} type="button" role="radio" aria-checked={o.v === value} className={s.chip} onClick={() => { if (o.v !== value) onPick(o.v); }}>{o.label}</button>)}</div>
    </div>
  );
}

function Upload({ label, busy, onFiles }: { label: string; busy: string | null; onFiles: (files: File[]) => void }) {
  return (
    <label className={s.file} aria-busy={!!busy}>{busy ?? label}
      <input type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={!!busy} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) onFiles(f); }} />
    </label>
  );
}

function DateForm({ slot, year, date, post }: { slot: string; year: number; date?: SeasonDate; post: Post }) {
  const t = useT("display");
  const [from, setFrom] = useState(date?.startsOn ?? ""), [to, setTo] = useState(date?.endsOn ?? ""), [name, setName] = useState(date?.nameAr ?? "");
  const save = (startsOn: string, endsOn: string) => void post({ action: "setDate", year, season: slot, startsOn, endsOn, nameAr: name });
  return (
    <div className={s.row}>
      {isSpecial(slot) && <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={t("occasionName")} aria-label={t("occasionName")} style={{ width: "auto", minWidth: 180 }} />}
      <DateInput label={t("from")} value={from} onChange={(v) => { setFrom(v); if (!to || to < v) setTo(v); }} />
      <DateInput label={t("to")} value={to} min={from} onChange={setTo} />
      <Button variant="ghost" className={s.tap} disabled={!from || !to} onClick={() => save(from, to)}>{t("saveDates")}</Button>
      {date && <Button variant="ghost" className={s.tap} onClick={() => save("", "")}>{t("clearDates")}</Button>}
    </div>
  );
}

const DateInput = ({ label, value, min, onChange }: { label: string; value: string; min?: string; onChange: (v: string) => void }) => (
  <label className={s.lbl}>{label}<Input type="date" value={value} min={min} onChange={(e) => onChange(e.target.value)} style={{ display: "block", minHeight: 44 }} /></label>
);

function AdForm({ year, post, busy, onFiles }: { year: number; post: Post; busy: string | null; onFiles: (files: File[]) => void }) {
  const t = useT("display");
  const [text, setText] = useState("");
  const add = async () => { if (await post({ action: "addText", year, textAr: text })) setText(""); };
  return (
    <>
      <p style={{ margin: 0, color: ui.color.muted, fontSize: ui.text.xs }}>{t("adsHint")}</p>
      <textarea value={text} maxLength={300} rows={2} onChange={(e) => setText(e.target.value)} placeholder={t("adText")} aria-label={t("adText")}
        style={{ width: "100%", boxSizing: "border-box", padding: sp(2), borderRadius: ui.radius.md, border: `1px solid ${ui.color.border}`, background: ui.color.surface, color: ui.color.text, font: "inherit" }} />
      <div className={s.row}>
        <Button className={s.tap} disabled={!text.trim()} onClick={() => void add()}>{t("addAdText")}</Button>
        <Upload label={t("addAdImage")} busy={busy} onFiles={onFiles} />
      </div>
    </>
  );
}

function Images({ imgs, year, post, base, ads = false }: { imgs: Img[]; year: number; post: Post; base: number; ads?: boolean }) {
  const t = useT("display");
  if (!imgs.length) return <p style={{ margin: 0, color: ui.color.muted }}>{t(ads ? "noAds" : "noImages")}</p>;
  const move = (i: number, d: -1 | 1) => {
    const ids = imgs.map((x) => x.id);
    [ids[i], ids[i + d]] = [ids[i + d]!, ids[i]!];
    void post({ action: "reorder", slot: imgs[0]!.slot, year, ids });
  };
  return <ul className={s.grid}>{imgs.map((img, i) => <ImageCard key={img.id} img={img} post={post} base={base} first={i === 0} last={i === imgs.length - 1} move={(d) => move(i, d)} />)}</ul>;
}

function ImageCard({ img, post, base, first, last, move }: { img: Img; post: Post; base: number; first: boolean; last: boolean; move: (d: -1 | 1) => void }) {
  const t = useT("display");
  const ad = img.slot === AD_SLOT;
  const set = (patch: Record<string, unknown>) => void post({ action: "setImage", id: img.id, patch });
  const toggle = (p: string) => set({ prayers: img.prayers.includes(p) ? img.prayers.filter((x) => x !== p) : [...img.prayers, p] });
  return (
    <li className={s.img}>
      <div className={s.pic}>
        {img.imageUrl ? <img src={img.imageUrl} alt="" loading="lazy" className={img.hidden ? s.off : undefined} /> : <span className={img.hidden ? s.off : undefined} style={{ padding: 10, fontWeight: 700, overflow: "auto", maxHeight: "100%" }}>{img.textAr}</span>}
        {img.hidden && <span style={{ position: "absolute", insetInlineStart: 8, top: 8 }}><Badge tone="neutral">{t("hiddenBadge")}</Badge></span>}
      </div>
      <div className={s.ctl}>
        <div className={s.small}>
          <button type="button" className={s.chip} disabled={first} aria-label={t("moveUp")} onClick={() => move(-1)}>↑</button>
          <button type="button" className={s.chip} disabled={last} aria-label={t("moveDown")} onClick={() => move(1)}>↓</button>
          <button type="button" className={s.chip} onClick={() => set({ hidden: !img.hidden })}>{t(img.hidden ? "show" : "hide")}</button>
          <button type="button" className={s.chip} style={{ color: ui.color.danger }} onClick={() => { if (window.confirm(t(ad ? "deleteAdQ" : "deleteImageQ"))) void post({ action: "deleteImage", id: img.id }); }}>{t("delete")}</button>
        </div>
        <label className={s.lbl}>{t("durationOne")}
          <Select value={img.durationSec ?? ""} style={{ minHeight: 44 }} onChange={(e) => set({ durationSec: e.target.value ? Number(e.target.value) : null })}>
            <option value="">{fill(t("durationYear"), { p0: t(`sec${base}`) })}</option>
            {DURATIONS.map((d) => <option key={d} value={d}>{t(`sec${d}`)}</option>)}
          </Select>
        </label>
        {ad ? <AdControls key={`${img.startsOn}${img.endsOn}${img.everyN}`} img={img} set={set} /> : (
          <div role="group" aria-label={t("prayersLabel")}>
            <div className={s.lbl} style={{ marginBottom: 4 }}>{t("prayersLabel")}{img.prayers.length === 0 && ` ${t("allTimes")}`}</div>
            <div className={s.small}>{PRAYERS.map((p) => <button key={p} type="button" className={s.chip} aria-pressed={img.prayers.includes(p)} onClick={() => toggle(p)}>{t(PRAYER_LABEL[p])}</button>)}</div>
          </div>
        )}
      </div>
    </li>
  );
}

function AdControls({ img, set }: { img: Img; set: (patch: Record<string, unknown>) => void }) {
  const t = useT("display");
  const [from, setFrom] = useState(img.startsOn!), [to, setTo] = useState(img.endsOn!);
  return (
    <>
      <div className={s.row}>
        <DateInput label={t("from")} value={from} onChange={(v) => { setFrom(v); if (to < v) setTo(v); }} />
        <DateInput label={t("to")} value={to} min={from} onChange={setTo} />
        {(from !== img.startsOn || to !== img.endsOn) && <Button className={s.tap} disabled={!from || !to} onClick={() => set({ startsOn: from, endsOn: to })}>{t("saveDates")}</Button>}
      </div>
      <label className={s.lbl}>{t("everyLabel")}
        <Select value={img.everyN ?? 3} style={{ minHeight: 44 }} onChange={(e) => set({ everyN: Number(e.target.value) })}>
          {[...new Set([1, 2, 3, 4, 5, 6, 8, 10, 15, 20, img.everyN ?? 3])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{fill(t("everyN"), { p0: n })}</option>)}
        </Select>
      </label>
    </>
  );
}

function CopyModal({ open, onClose, to, years, counts, post, done }: { open: boolean; onClose: () => void; to: number; years: number[]; counts: Record<string, number>; post: Post; done: (n: number) => void }) {
  const t = useT("display");
  const [from, setFrom] = useState<number | null>(null);
  const src = from !== null && years.includes(from) ? from : years.at(-1) ?? null;
  const go = async () => { const r = await post({ action: "copyYear", from: src, to }); if (r) { done(r.copied ?? 0); onClose(); } };
  return (
    <Modal open={open} onClose={onClose} title={fill(t("copyTo"), { p0: to })} footer={<><Button className={s.tap} disabled={src === null} onClick={() => void go()}>{t("copyNow")}</Button><Button variant="ghost" className={s.tap} onClick={onClose}>{t("cancelEdit")}</Button></>}>
      <Select value={src ?? ""} onChange={(e) => setFrom(Number(e.target.value))} aria-label={t("copyYear")}>
        {years.map((y) => <option key={y} value={y}>{fill(t("copyOption"), { p0: y, p1: counts[y] ?? 0 })}</option>)}
      </Select>
      <p style={{ color: ui.color.muted, marginBottom: 0 }}>{t("copyNote")}</p>
    </Modal>
  );
}
