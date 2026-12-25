"use client";

import { useCallback, useEffect, useState } from "react";

import s from "@/components/baydar/baydar.module.css";
import { call } from "@/components/baydar/client";
import { AppShell, Modal, Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import type { MarketPricing } from "@/lib/market-price";
import { fill, num } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import type { PriceChange } from "@/server/market-settings";

type State = { pricing: MarketPricing; changes: PriceChange[] };
const URL_ = "/api/admin/market/settings";
const FIELDS = [["add", "setAdd"], ["cap", "setCap"], ["budget", "setBudget"]] as const;

/** إعدادات البيدر: الإضافة، والحدّ الأعلى، والميزانية. ولا يتغيّر سعر جائزةٍ قائمة إلّا بـ«أعد التسعير» بعد تأكيده. */
export default function MarketSettingsPage() {
  const t = useT("market"), locale = useLocale();
  const { me } = useMe();
  const [state, setState] = useState<State | null>(null);
  const [form, setForm] = useState({ add: "", cap: "", budget: "" });
  const [picked, setPicked] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const n = (x: number) => num(x, locale);

  const show = useCallback((x: State) => { setState(x); setForm({ add: String(x.pricing.add), cap: String(x.pricing.cap), budget: String(x.pricing.budget) }); }, []);
  useEffect(() => { void call<State>(URL_).then((r) => (r.data ? show(r.data) : setNote({ ok: false, text: r.error ?? t("errFetchItems") }))); }, [show, t]);

  const send = async (method: "PUT" | "POST", body: object, done: string) => {
    setBusy(true); setNote(null);
    const r = await call<State>(URL_, { method, body });
    setBusy(false);
    if (r.data) { show(r.data); setPicked(null); } else if (method === "POST") { setPicked(null); void call<State>(URL_).then((x) => x.data && show(x.data)); }
    setNote({ ok: !!r.data, text: r.data ? done : r.error ?? t("errSave") });
  };
  const save = () => void send("PUT", Object.fromEntries(FIELDS.map(([k]) => [k, form[k].trim() === "" ? NaN : Number(form[k])])), t("setSaved"));
  const reprice = () => void send("POST", { changes: state!.changes.filter((c) => picked!.includes(c.id)).map(({ id, from, to }) => ({ id, from, to })) }, t("repriceDone"));

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/market" title={t("setTitle")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbBaydar"), href: "/admin/market" }, { label: t("setTitle") }]}>
      {note && <p role={note.ok ? "status" : "alert"} className={note.ok ? m.note : m.error} style={{ marginBottom: 12 }}>{note.text}</p>}
      {!state ? !note && <Skeleton height={260} /> : (
        <div className={s.page} style={{ maxWidth: 620 }}>
          <section className={s.box}>
            <h2>{t("setPricing")}</h2>
            <p className={s.sub}>{t("setRule")}</p>
            <div className={s.fields}>{FIELDS.map(([k, label]) => <label key={k} className={m.field}>{t(label)}<input type="number" min="0" inputMode="numeric" data-testid={`set-${k}`} value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} /></label>)}</div>
            <div className={s.acts}><button type="button" className={m.btnPrimary} disabled={busy} onClick={save}>{t("formSaveEdit")}</button></div>
          </section>
          <section className={s.box} data-testid="reprice">
            <h2>{t("reprice")}</h2>
            <p className={s.sub}>{state.changes.length ? fill(t("repriceWaiting"), { n: n(state.changes.length) }) : t("repriceNone")}</p>
            {state.changes.length > 0 && <div className={s.acts}><button type="button" className={m.btn} onClick={() => setPicked(state.changes.map((c) => c.id))}>{t("reprice")}</button></div>}
          </section>
        </div>
      )}
      <Modal open={!!picked} onClose={() => setPicked(null)} title={t("reprice")} footer={<button type="button" className={`${m.btnPrimary} ${s.tap}`} disabled={busy || !picked?.length} onClick={reprice}>{fill(t("repriceConfirm"), { n: n(picked?.length ?? 0) })}</button>}>
        <div className={m.form}>
          <p className={s.sub}>{t("repriceText")}</p>
          {state?.changes.map((c) => (
            <label key={c.id} className={s.change}>
              <input type="checkbox" checked={picked?.includes(c.id) ?? false} onChange={() => setPicked((p) => (p!.includes(c.id) ? p!.filter((x) => x !== c.id) : [...p!, c.id]))} />
              <span>{c.nameAr}<br /><small className={s.sub}>{fill(t("riyals"), { n: n(c.priceRiyal) })}</small></span>
              <b>{fill(t("oldNew"), { old: n(c.from), new: n(c.to) })}</b>
            </label>
          ))}
        </div>
      </Modal>
    </AppShell>
  );
}
