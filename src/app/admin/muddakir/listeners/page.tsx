"use client";

import { useState } from "react";
import type { ListenerRow, ListenersAdmin } from "@/server/muddakir-listeners";
import { AppShell, Modal, Phone, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { normalizeArabic } from "@/lib/normalize-arabic";
import { bothCalendars, fill, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import { useMe } from "@/lib/useMe";
import s from "./listeners.module.css";

const API = "/api/muddakir/listeners";

/** مسمّعو اليوم القرآنيّ: رابط تسجيلهم، وإسناد الحفّاظ إليهم، وإيقافهم. */
export default function ListenersPage() {
  const { me } = useMe();
  const t = useT("listeners");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);
  const { data, state, retry } = useLoad<ListenersAdmin>(API);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [editing, setEditing] = useState<ListenerRow | null>(null);

  const send = async (body: object): Promise<boolean> => {
    setBusy(true); setError(null);
    const res = await apiFetch(API, { method: "POST", body }).catch(() => null);
    setBusy(false);
    if (!res?.ok) { setError(t("failed")); return false; }
    retry();
    return true;
  };
  const copy = async (id: string, url: string) => {
    try { await navigator.clipboard.writeText(url); setCopied(id); } catch { /* الرابط ظاهرٌ في الحقل ليُنسخ باليد */ }
  };
  const nameOf = new Map((data?.hafiz ?? []).map((h) => [h.studentId, h.name]));

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name} activeHref="/admin/muddakir/listeners" title={t("title")} crumbs={[{ label: t("crumb") }]}>
      {state === "failed" && !data && <p role="alert" className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={retry}>{t("retry")}</button></p>}
      {error && !editing && <p role="alert" className={c.error}>{error}</p>}
      {!data ? state !== "failed" && <Skeleton height={320} /> : (
        <div className={`${c.form} ${s.page}`}>
          <section className={c.card} data-testid="listener-links">
            <h2>{t("linkTitle")}</h2>
            <p className={c.sub}>{t("linkNote")}</p>
            {data.invites.map((i) => (
              <div key={i.id} className={s.link} data-testid="listener-link">
                <input readOnly dir="ltr" value={i.url} aria-label={t("linkTitle")} onFocus={(e) => e.target.select()} />
                <span className={c.sub}>{fill(t("until"), { date: bothCalendars(makkahDayDate(new Date(i.expiresAt)), locale) })}</span>
                <div className={c.acts}>
                  <button type="button" className={c.btnPrimary} onClick={() => void copy(i.id, i.url)}>{t(copied === i.id ? "copied" : "copy")}</button>
                  <a className={c.btn} target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(fill(t("message"), { url: i.url }))}`}>{t("whatsapp")}</a>
                  <button type="button" className={c.btn} disabled={busy} onClick={() => void send({ action: "stopInvite", id: i.id })}>{t("stopLink")}</button>
                </div>
              </div>
            ))}
            <button type="button" className={data.invites.length ? c.btn : c.btnPrimary} disabled={busy} onClick={() => void send({ action: "invite" })}>{t("create")}</button>
          </section>

          <section className={c.card}>
            <h2>{fill(t("listTitle"), { n: n(data.listeners.length) })}</h2>
            {data.listeners.length === 0 && <p className={c.empty}>{t("none")}</p>}
            {data.listeners.map((l) => (
              <article key={l.userId} className={s.item} data-testid="listener">
                <div className={s.who}>
                  <b className={l.stopped ? c.off : undefined}>{l.name}</b>
                  {l.stopped && <span className={`${c.badge} ${c.no}`}>{t("stopped")}</span>}
                  {l.phone && <span className={c.sub}><Phone value={l.phone} /></span>}
                </div>
                <p className={c.sub}>{l.studentIds.length ? l.studentIds.map((id) => nameOf.get(id)).join(" · ") : t("noHafiz")}</p>
                <div className={c.acts}>
                  {!l.stopped && <button type="button" className={c.btnPrimary} disabled={busy} onClick={() => { setError(null); setEditing(l); }}>{t("assign")}</button>}
                  <button type="button" className={c.btn} disabled={busy} onClick={() => void send({ action: l.stopped ? "resume" : "stop", userId: l.userId })}>{t(l.stopped ? "resume" : "stop")}</button>
                </div>
              </article>
            ))}
          </section>
        </div>
      )}
      {editing && data && (
        <AssignDialog listener={editing} data={data} busy={busy} error={error} onClose={() => { setError(null); setEditing(null); }}
          onSave={async (studentIds) => { if (await send({ action: "assign", userId: editing.userId, studentIds })) setEditing(null); }} />
      )}
    </AppShell>
  );
}

/** البحث واختيار الحفّاظ: المختارون أوّلاً، ومن كان عند مسمّعٍ آخر يُذكر مسمّعه. */
function AssignDialog({ listener, data, busy, error, onClose, onSave }: { listener: ListenerRow; data: ListenersAdmin; busy: boolean; error: string | null; onClose: () => void; onSave: (ids: string[]) => void }) {
  const t = useT("listeners");
  const locale = useLocale();
  const [picked, setPicked] = useState(() => new Set(listener.studentIds));
  const [search, setSearch] = useState("");
  const holder = new Map(data.listeners.filter((l) => l.userId !== listener.userId && !l.stopped).flatMap((l) => l.studentIds.map((id) => [id, l.name] as const)));
  const q = normalizeArabic(search);
  const first = new Set(listener.studentIds);
  const shown = data.hafiz.filter((h) => !q || normalizeArabic(h.name).includes(q)).sort((a, b) => Number(first.has(b.studentId)) - Number(first.has(a.studentId)));
  const toggle = (id: string) => setPicked((p) => { const next = new Set(p); if (!next.delete(id)) next.add(id); return next; });

  return (
    <Modal open title={fill(t("assignTo"), { name: listener.name })} onClose={onClose}
      footer={<>
        <button type="button" className={`${c.btnPrimary} ${s.tall}`} disabled={busy} onClick={() => onSave([...picked])}>{fill(t("save"), { n: num(picked.size, locale) })}</button>
        <button type="button" className={`${c.btn} ${s.tall}`} disabled={busy} onClick={onClose}>{t("cancel")}</button>
      </>}>
      {error && <p role="alert" className={c.error}>{error}</p>}
      <div className={c.head}><input type="search" className={s.tall} placeholder={t("search")} aria-label={t("search")} value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      {shown.length === 0 && <p className={c.empty}>{t("noMatch")}</p>}
      {shown.map((h) => (
        <label key={h.studentId} className={`${c.check} ${s.pick}`}>
          <input type="checkbox" checked={picked.has(h.studentId)} onChange={() => toggle(h.studentId)} />
          <span><b>{h.name}</b>{holder.has(h.studentId) && <><br /><span className={c.sub}>{fill(t("with"), { name: holder.get(h.studentId)! })}</span></>}</span>
        </label>
      ))}
    </Modal>
  );
}
