"use client";

import { useSide } from "@/lib/useAdminMode";
import { KhatmLine } from "@/components/Khatm";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { AdminStudentRow } from "@/server/students";
import { AppShell, RowMenu, Skeleton, type RowAction } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { normalizeArabic } from "@/lib/normalize-arabic";
import { fill, num } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import { useNarrow } from "@/lib/use-narrow";
import { StudentDialog, type DialogKind } from "./_Dialogs";

export type Row = Omit<AdminStudentRow, "suspendedAt"> & { suspendedAt: string | null };
export interface CircleOption { id: string; nameAr: string; gender?: string; isDisabled?: boolean }

const CHIPS = {
  all: (r: Row) => r.state !== "WITHDRAWN",
  placement: (r: Row) => r.needsPlacement,
  pending: (r: Row) => !!r.pendingPlacementId,
  suspended: (r: Row) => !!r.suspendedAt,
  noGuardian: (r: Row) => r.lacksGuardian && r.state !== "WITHDRAWN",
  withdrawn: (r: Row) => r.state === "WITHDRAWN",
};
type Chip = keyof typeof CHIPS;
const CHIP_TEXT: Record<Chip, string> = { all: "chipAll", placement: "chipPlacement", pending: "chipPending", suspended: "chipSuspended", noGuardian: "chipNoGuardian", withdrawn: "chipWithdrawn" };
const PROGRAM_TEXT: Record<string, string> = { MARAQI: "maraqi", QAIDAH_MADANIYYAH: "civilBase", MUDDAKIR: "grpMuddakir", WEEKLY: "weekly" };
/** حالاتٌ يغني عنها اسم البرنامج في الشارات. */
const PLAIN_STATES = ["IN_MARAQI", "IN_QAIDAH"];
const MAX_BADGES = 3;
const NONE = "-";

/** قائمة الطلاب (§٤): جدولٌ مضغوط على الحاسوب، وبطاقةٌ لكلّ طالب على الجوال، و«⋯» واحد للإجراءات. */
export default function AdminStudentsPage() {
  const { me } = useMe();
  const { side, base } = useSide();
  const t = useT("studentsList");
  const tn = useT("nav");
  const locale = useLocale();
  const n = (x: number) => num(x, locale);

  const muddakir = side === "muddakir";
  const [rows, setRows] = useState<Row[] | null>(null);
  const [circles, setCircles] = useState<CircleOption[]>([]);
  const [failed, setFailed] = useState<"auth" | "load" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState({ chip: "all" as Chip, search: "", group: "", state: "" });
  const { chip, search, group, state } = filter;
  /** طالبٌ وصل إليه المدير من رابط «يحتاجون متابعة»: يظهر وحده وقائمته مفتوحة. */
  const [focus, setFocus] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: DialogKind; row: Row } | null>(null);

  const load = useCallback(async () => {
    setFailed(null);
    const [students, list] = await Promise.all([apiFetch(`/api/admin/students?mode=${side}`).catch(() => null), apiFetch("/api/admin/circles").catch(() => null)]);
    if (students?.status === 401 || students?.status === 403) { setFailed("auth"); return; }
    if (!students?.ok) { setFailed("load"); return; }
    setRows(((await students.json()) as { students?: Row[] }).students ?? []);
    if (list?.ok) setCircles(((await list.json()) as { circles?: CircleOption[] }).circles ?? []);
  }, [side]);
  useEffect(() => {
    setFocus(new URLSearchParams(window.location.search).get("student"));
    void load();
  }, [load]);

  const roles = me?.roles ?? [];
  const superAdmin = roles.includes("SUPER_ADMIN");
  const manages = superAdmin || roles.includes("CIRCLE_MANAGER");
  const records = superAdmin || roles.includes("REGISTRAR");

  const counts = useMemo(() => Object.fromEntries((Object.keys(CHIPS) as Chip[]).map((k) => [k, (rows ?? []).filter(CHIPS[k]).length])) as Record<Chip, number>, [rows]);
  /** ما يُجمع به: الحلقة، أو المشرف في مُدَّكِر (برنامجٌ بلا حلقات). */
  const groupOf = (r: Row) => (muddakir ? r.supervisor : r.circle);
  const groups = muddakir ? [...new Set((rows ?? []).flatMap((r) => r.supervisor ?? []))].sort((a, b) => a.localeCompare(b, "ar")) : circles.map((x) => x.nameAr);
  const states = useMemo(() => [...new Set((rows ?? []).map((r) => r.state))], [rows]);
  const focused = focus ? rows?.find((r) => r.id === focus) : undefined;
  const q = normalizeArabic(search);
  const shown = focused ? [focused] : (rows ?? []).filter((r) =>
    CHIPS[chip](r) && (!group || (group === NONE ? !groupOf(r) : groupOf(r) === group)) && (!state || r.state === state) && (!q || normalizeArabic(r.name).includes(q)));

  const narrow = (change: Partial<typeof filter>) => { setFilter((f) => ({ ...f, ...change })); setFocus(null); };

  const call = async (url: string, body: unknown) => {
    setError(null);
    const res = await apiFetch(url, { method: "POST", body }).catch(() => null);
    if (res?.ok) { void load(); return; }
    const j = (await res?.json().catch(() => null)) as { error?: string } | null | undefined;
    setError(j?.error ?? t("failed"));
  };
  const decide = (r: Row, decision: "APPROVED" | "REJECTED") => {
    const note = decision === "REJECTED" ? window.prompt(t("rejectPrompt"))?.trim() : undefined;
    if (decision === "REJECTED" && !note) return;
    void call(`/api/placements/${r.pendingPlacementId}/decision`, { decision, note });
  };

  const menu = (r: Row) => {
    const open = (kind: DialogKind): (() => void) => () => setDialog({ kind, row: r });
    const active = !!r.enrollmentId && r.state !== "WITHDRAWN";
    const when = (ok: unknown, ...items: RowAction[]): RowAction[] => (ok ? items : []);
    return (
      <RowMenu name={r.name} defaultOpen={r.id === focus} groups={[
        [
          ...when(r.pendingPlacementId && manages, { label: t("aApprove"), onSelect: () => decide(r, "APPROVED") }, { label: t("aReject"), onSelect: () => decide(r, "REJECTED"), danger: true }),
          ...when(r.state === "AWAITING_READING_TEST" && !r.pendingPlacementId && records, { label: t("aReadingTest"), onSelect: open("reading") }),
        ],
        [
          ...when(manages && active && !muddakir, { label: t("aUnified"), href: `/admin/unified?student=${r.id}` }),
          ...when(manages, { label: t("aEdit"), onSelect: open("edit") }),
          ...when(manages && !muddakir, { label: t("aPlacement"), href: `/admin/students/${r.id}/placement` }, { label: t("aWeakness"), href: `/admin/students/${r.id}/weakness` }),
        ],
        when(manages && active,
          ...(r.suspendedAt
            ? [{ label: t("aResume"), onSelect: () => void call(`/api/admin/students/${r.id}/actions`, { action: "resume" }) }]
            : [...when(!muddakir, { label: t("aTransfer"), onSelect: open("transfer") }), { label: t("aSuspend"), onSelect: open("suspend") }, r.program === "MUDDAKIR" ? { label: t("aExpel"), href: `/admin/muddakir/expel?hafiz=${r.id}` } : { label: t("aExpel"), onSelect: open("expel"), danger: true }])),
        when(manages && !r.enrollmentId && r.state === "WITHDRAWN", { label: t("aDelete"), onSelect: open("delete"), danger: true }),
      ]} />
    );
  };

  const badges = (r: Row) => {
    const all: { text: string; tone?: string }[] = [
      ...(r.needsPlacement ? [{ text: t("bPlacement"), tone: c.warn }] : []),
      ...(r.pendingPlacementId ? [{ text: t("bPending"), tone: c.warn }] : []),
      ...(r.suspendedAt ? [{ text: t("bSuspended"), tone: c.no }] : []),
      ...(r.program ? [{ text: tn(PROGRAM_TEXT[r.program] ?? "maraqi"), tone: c.ok }] : []),
      ...(r.program && PLAIN_STATES.includes(r.state) ? [] : [{ text: t(`st${r.state}`) }]),
      ...(r.lacksGuardian ? [{ text: t("bNoGuardian"), tone: c.no }] : []),
    ];
    const rest = all.slice(MAX_BADGES);
    return (
      <span className={c.badges}>
        {all.slice(0, MAX_BADGES).map((b) => <span key={b.text} className={`${c.badge} ${b.tone ?? ""}`}>{b.text}</span>)}
        {rest.length > 0 && <span className={c.badge} title={rest.map((b) => b.text).join(" · ")}>+{n(rest.length)}</span>}
        {r.needsPlacement && manages && <Link className={c.link} href={`/admin/students/${r.id}/placement`}>{t("placeNow")}</Link>}
      </span>
    );
  };
  const title = t(muddakir ? "titleHafiz" : "title");
  const age = (r: Row) => (r.age === null ? null : fill(t("years"), { n: n(r.age) }));

  return (
    <AppShell roles={roles} userName={me?.name} activeHref={`${base}/students`} title={rows ? `${title} (${n(counts.all)})` : title}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: title }]}>
      {failed === "auth" && <p className={c.error}>{t("noPermission")}</p>}
      {failed === "load" && <p className={c.error}>{t("loadFailed")} <button type="button" className={c.btn} onClick={() => void load()}>{t("retry")}</button></p>}
      {error && <p className={c.error} role="alert">{error}</p>}
      {!rows && !failed && <Skeleton height={320} />}

      {rows && (
        <>
          <div className={c.head}>
            <input type="search" placeholder={t("search")} aria-label={t("search")} value={search} onChange={(e) => narrow({ search: e.target.value })} />
            <select aria-label={t(muddakir ? "colSupervisor" : "colCircle")} value={group} onChange={(e) => narrow({ group: e.target.value })}>
              <option value="">{t(muddakir ? "allSupervisors" : "allCircles")}</option>
              {muddakir && <option value={NONE}>{t("noSupervisor")}</option>}
              {groups.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
            <select aria-label={t("colState")} value={state} onChange={(e) => narrow({ state: e.target.value })}>
              <option value="">{t("allStates")}</option>
              {states.map((x) => <option key={x} value={x}>{t(`st${x}`)}</option>)}
            </select>
            {manages && !muddakir && <Link className={c.btnPrimary} data-testid="open-add-student" href="/admin/students/new">{t("add")}</Link>}
          </div>
          <div className={c.chips}>
            {(Object.keys(CHIPS) as Chip[]).filter((k) => k === "all" || counts[k] > 0 || k === chip).map((k) => (
              <button key={k} type="button" className={c.chip} aria-pressed={!focused && chip === k} data-testid={`chip-${k}`} onClick={() => narrow({ chip: k })}>
                {t(CHIP_TEXT[k])}<b>{n(counts[k])}</b>
              </button>
            ))}
          </div>

          {shown.length === 0 ? <div className={`${c.card} ${c.empty}`}>{t(muddakir ? "emptyHafiz" : "empty")}</div> : (
            <Rows rows={shown} head={[t("colName"), t("colState"), t(muddakir ? "colSupervisor" : "colCircle"), t("colGuardian")]} group={(r) => groupOf(r) ?? <span className={c.sub}>{t(muddakir ? "noSupervisor" : "noCircle")}</span>} age={age} badges={badges} menu={menu} khatm={manages || records} />
          )}
        </>
      )}

      {dialog && <StudentDialog key={`${dialog.kind}-${dialog.row.id}`} kind={dialog.kind} row={dialog.row} circles={circles} canReveal={records} onClose={() => setDialog(null)} onDone={() => void load()} />}
    </AppShell>
  );
}

type Cell = (r: Row) => React.ReactNode;

function Rows({ rows, head, group, age, badges, menu, khatm }: { khatm: boolean; rows: Row[]; head: string[]; group: Cell; age: Cell; badges: Cell; menu: Cell }) {
  if (useNarrow()) {
    return (
      <div className={c.grid}>
        {rows.map((r) => (
          <article key={r.id} className={c.card} data-testid="student-row">
            <div className={c.cardTop}><span>{r.name}</span>{menu(r)}</div>
            {khatm && <KhatmLine studentId={r.id} />}
            <div className={c.line}><span className={c.grow}>{age(r)}{age(r) && " · "}{group(r)}{r.guardian && ` · ${r.guardian}`}</span></div>
            {badges(r)}
          </article>
        ))}
      </div>
    );
  }
  return (
    <div className={c.wrap}>
      <table className={c.table}>
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}<th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} data-testid="student-row">
              <td><span className={c.name}>{r.name}</span> <span className={c.sub}>{age(r)}</span>{khatm && <KhatmLine studentId={r.id} />}</td>
              <td>{badges(r)}</td>
              <td>{group(r)}</td>
              <td className={c.sub}>{r.guardian ?? "—"}</td>
              <td>{menu(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
