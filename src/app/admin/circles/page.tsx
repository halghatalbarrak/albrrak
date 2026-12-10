"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { useMe } from "@/lib/useMe";
import { AppShell, Button, EmptyState, ListToolbar, Skeleton, ui, sp } from "@/components/ui";
import { normalizeArabic } from "@/lib/normalize-arabic";
import { tCircles as t } from "@/i18n/ar/circles";
import { navAr } from "@/i18n/ar/nav";
import { arNum } from "@/lib/format";
import { Role } from "@prisma/client";

// — ألوان شارات البرامج —
const PROGRAM_BADGE: Record<string, { bg: string; color: string }> = {
  MARAQI:            { bg: "rgba(47,107,79,.12)", color: "#2F6B4F" },
  QAIDAH_MADANIYYAH: { bg: "rgba(91,77,143,.1)",  color: "#5B4D8F" },
};
const BADGE_DEFAULT = { bg: ui.color.soft, color: ui.color.muted };

const PROGRAM_AR: Record<string, string> = {
  QAIDAH_MADANIYYAH: navAr.civilBase, MARAQI: navAr.maraqi,
  MUDDAKIR: navAr.grpMuddakir, WEEKLY: navAr.weekly,
};

const SLOT_AR: Record<string, string> = { ASR: t("slotAsr"), MAGHRIB: t("slotMaghrib"), ISHA: t("slotIsha") };

interface Circle {
  id: string;
  nameAr: string;
  timeSlot: string;
  gender: string;
  programCounts: { programKey: string; n: number }[];
  teacherName: string | null;
}

async function getToken(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

function studentCountLabel(n: number): string {
  if (n === 1) return `١ ${t("studentCountSingular")}`;
  if (n === 2) return `٢ ${t("studentCountDual")}`;
  return `${arNum(n)} ${t("studentCountPlural")}`;
}

// — شارة صغيرة —
function Badge({ label, bg, color }: { label: string; bg: string; color: string }) {
  return (
    <span style={{
      display: "inline-block", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap",
      background: bg, color, borderRadius: 999, padding: "1px 8px", lineHeight: "20px",
    }}>
      {label}
    </span>
  );
}

// — قائمة ⋯ داخل البطاقة —
function CircleMenu({
  circle, tok, isManager, onDeleted,
}: {
  circle: Circle; tok: string; isManager: boolean; onDeleted: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [delErr, setDelErr] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function close(e: MouseEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  async function doDelete() {
    setDeleting(true);
    const res = await fetch(`/api/admin/circles/${circle.id}`, { method: "DELETE", headers: { authorization: `Bearer ${tok}` } });
    if (res.status === 204) { onDeleted(circle.id); return; }
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    setDelErr(j.error ?? t("errCreateCircle"));
    setDeleting(false); setConfirming(false);
  }

  if (!isManager) return null;

  const menuItem: React.CSSProperties = {
    display: "block", width: "100%", textAlign: "right", background: "none", border: "none",
    padding: `${sp(2)} ${sp(3)}`, fontSize: ui.text.xs, cursor: "pointer", color: ui.color.text,
    fontFamily: ui.font, whiteSpace: "nowrap",
  };

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        aria-label={t("menuActionsLabel")}
        onClick={() => { setOpen((o) => !o); setConfirming(false); setDelErr(null); }}
        style={{ background: "none", border: "none", cursor: "pointer", fontSize: 18, lineHeight: 1,
          color: ui.color.muted, padding: `0 ${sp(1)}`, borderRadius: ui.radius.sm }}
      >
        ⋯
      </button>
      {open && (
        <div style={{
          position: "absolute", top: "100%", left: 0, zIndex: 100,
          background: ui.color.surface, border: `1px solid ${ui.color.border}`,
          borderRadius: ui.radius.md, boxShadow: "0 4px 12px rgba(0,0,0,.12)",
          minWidth: 150, padding: `${sp(1)} 0`,
        }}>
          <Link href={`/admin/circles/${circle.id}/edit`} style={{ ...menuItem, textDecoration: "none" }}
            onClick={() => setOpen(false)}>
            {t("editBtn")}
          </Link>
          <button style={{ ...menuItem, color: ui.color.muted }} disabled>
            {t("menuTransferStudents")}
          </button>
          <button style={{ ...menuItem, color: ui.color.muted }} disabled>
            {t("menuDisable")}
          </button>
          <div style={{ borderTop: `1px solid ${ui.color.border}`, margin: `${sp(1)} 0` }} />
          {confirming ? (
            <div style={{ padding: `${sp(1)} ${sp(3)}`, display: "flex", flexDirection: "column", gap: sp(1) }}>
              <div style={{ display: "flex", gap: sp(1) }}>
                <button
                  style={{ ...menuItem, padding: `${sp(1)} ${sp(2)}`, color: ui.color.danger, fontWeight: 700, width: "auto" }}
                  disabled={deleting} onClick={doDelete}
                >
                  {deleting ? t("savingBtn") : t("deleteConfirmBtn")}
                </button>
                <button
                  style={{ ...menuItem, padding: `${sp(1)} ${sp(2)}`, width: "auto", color: ui.color.muted }}
                  onClick={() => { setConfirming(false); setDelErr(null); }}
                >
                  {t("deleteCancelBtn")}
                </button>
              </div>
              {delErr && <span style={{ fontSize: 12, color: ui.color.danger }}>{delErr}</span>}
            </div>
          ) : (
            <button style={{ ...menuItem, color: ui.color.danger }}
              onClick={() => setConfirming(true)}>
              {t("deleteBtn")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// — بطاقة حلقة واحدة —
function CircleCard({
  circle, tok, isManager, onDeleted,
}: {
  circle: Circle; tok: string; isManager: boolean; onDeleted: (id: string) => void;
}) {
  const totalStudents = circle.programCounts.reduce((s, pc) => s + pc.n, 0);

  return (
    <div style={{
      background: ui.color.surface, border: `1px solid ${ui.color.border}`,
      borderRadius: ui.radius.lg, padding: `${sp(3)} ${sp(4)}`,
      boxShadow: "0 1px 3px rgba(60,50,40,.08)", display: "flex", flexDirection: "column", gap: sp(2),
      minHeight: 0,
    }}>
      {/* السطر ١: الاسم + ⋯ */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: sp(2) }}>
        <Link
          href={`/admin/circles/${circle.id}`}
          style={{ fontWeight: 700, fontSize: ui.text.base, color: ui.color.text,
            textDecoration: "none", lineHeight: 1.3, flex: 1, minWidth: 0 }}
        >
          {circle.nameAr}
        </Link>
        <CircleMenu circle={circle} tok={tok} isManager={isManager} onDeleted={onDeleted} />
      </div>

      {/* السطر ٢: وقت + جنس + المعلّم */}
      <div style={{ display: "flex", alignItems: "center", gap: sp(1.5), flexWrap: "wrap", fontSize: ui.text.xs }}>
        <Badge label={SLOT_AR[circle.timeSlot] ?? circle.timeSlot} bg={ui.color.soft} color={ui.color.muted} />
        <Badge
          label={circle.gender === "MALE" ? t("genderMale") : t("genderFemale")}
          bg={ui.color.soft} color={ui.color.muted}
        />
        {circle.teacherName && (
          <span style={{ color: ui.color.muted, whiteSpace: "nowrap" }}>
            · {t("teacherPrefix")}: {circle.teacherName}
          </span>
        )}
        {!circle.teacherName && (
          <Link href={`/admin/circles/${circle.id}/edit`} style={{ color: ui.color.danger, fontSize: 12 }}>
            {t("noTeacherMsg")}
          </Link>
        )}
      </div>

      {/* السطر ٣: عدد الطلاب + شارات البرامج */}
      <div style={{ display: "flex", alignItems: "center", gap: sp(1.5), flexWrap: "wrap", fontSize: ui.text.xs }}>
        <span style={{ fontWeight: 600, color: ui.color.text, whiteSpace: "nowrap" }}>
          {studentCountLabel(totalStudents)}
        </span>
        {circle.programCounts.map((pc) => {
          const badge = PROGRAM_BADGE[pc.programKey] ?? BADGE_DEFAULT;
          return (
            <Badge
              key={pc.programKey}
              label={`${PROGRAM_AR[pc.programKey] ?? pc.programKey} ${arNum(pc.n)}`}
              bg={badge.bg} color={badge.color}
            />
          );
        })}
      </div>

      {/* السطر ٤: خريطة الضعف */}
      <div>
        <Link
          href={`/admin/circles/${circle.id}/weakness`}
          style={{ fontSize: ui.text.xs, fontWeight: 600, color: ui.color.primary, textDecoration: "none" }}
        >
          {t("weaknessMapLink")} ←
        </Link>
      </div>
    </div>
  );
}

export default function AdminCirclesPage() {
  const { me } = useMe();
  const router = useRouter();
  const [circles, setCircles] = useState<Circle[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tok, setTok] = useState<string>(""); // non-null after load
  const [search, setSearch] = useState("");
  const [filterSlot, setFilterSlot] = useState("");
  const [filterGender, setFilterGender] = useState("");

  const isManager = me?.roles.some((r) => r === Role.CIRCLE_MANAGER || r === Role.SUPER_ADMIN) ?? false;

  const load = useCallback(async () => {
    const demoRole = document.cookie.match(/demo-role=([^;]+)/)?.[1];
    if (demoRole) {
      const res = await fetch("/api/demo/admin/circles");
      if (!res.ok) { setErr(t("errLoadCircles")); return; }
      const data = (await res.json().catch(() => ({}))) as { circles?: Circle[] };
      setCircles(Array.isArray(data.circles) ? data.circles : []);
      return;
    }
    const t_ = await getToken();
    if (!t_) { window.location.href = "/login"; return; }
    setTok(t_);
    const res = await fetch("/api/admin/circles", { headers: { authorization: `Bearer ${t_}` } });
    if (res.status === 403) { setErr(t("errForbidden")); return; }
    if (!res.ok) { setErr(t("errLoadCircles")); return; }
    const data = (await res.json().catch(() => ({}))) as { circles?: Circle[] };
    setCircles(Array.isArray(data.circles) ? data.circles : []);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    if (!circles) return null;
    const q = normalizeArabic(search);
    return circles.filter((c) => {
      if (q && !normalizeArabic(c.nameAr).includes(q)) return false;
      if (filterSlot && c.timeSlot !== filterSlot) return false;
      if (filterGender && c.gender !== filterGender) return false;
      return true;
    });
  }, [circles, search, filterSlot, filterGender]);

  const selectStyle: React.CSSProperties = {
    border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.md,
    padding: `${sp(1.5)} ${sp(2)}`, fontSize: ui.text.xs,
    background: ui.color.surface, color: ui.color.text,
  };

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/circles"
      title={`${t("listTitle")}${circles ? ` (${arNum(circles.length)})` : ""}`}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("crumbCircles") }]}>

      {err && !circles && <p style={{ color: ui.color.danger }}>{err}</p>}
      {!err && !circles && (
        <div className="circles-grid">
          {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} height={120} />)}
        </div>
      )}

      {circles && (
        <>
          <ListToolbar value={search} onChange={setSearch} placeholder={t("searchPlaceholder")}>
            <select value={filterSlot} onChange={(e) => setFilterSlot(e.target.value)} style={selectStyle}>
              <option value="">{t("filterAllSlots")}</option>
              <option value="ASR">{t("slotAsr")}</option>
              <option value="MAGHRIB">{t("slotMaghrib")}</option>
              <option value="ISHA">{t("slotIsha")}</option>
            </select>
            <select value={filterGender} onChange={(e) => setFilterGender(e.target.value)} style={selectStyle}>
              <option value="">{t("filterAllGenders")}</option>
              <option value="MALE">{t("genderMale")}</option>
              <option value="FEMALE">{t("genderFemale")}</option>
            </select>
            <div style={{ marginRight: "auto" }}>
              <Button onClick={() => router.push("/admin/circles/new")}>{t("newBtn")}</Button>
            </div>
          </ListToolbar>

          {filtered!.length === 0
            ? <EmptyState title={t("emptyTitle")} description={t("emptyDescription")} />
            : (
              <div className="circles-grid" style={{ marginTop: sp(4) }}>
                {filtered!.map((c) => (
                  <CircleCard
                    key={c.id} circle={c} tok={tok}
                    isManager={isManager}
                    onDeleted={(id) => setCircles((prev) => prev?.filter((x) => x.id !== id) ?? null)}
                  />
                ))}
              </div>
            )
          }
        </>
      )}
    </AppShell>
  );
}
