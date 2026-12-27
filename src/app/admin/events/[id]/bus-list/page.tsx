"use client";

import type { Locale } from "@/lib/locale";
import { useFormat } from "@/i18n/useFormat";
import { fill, INTL } from "@/lib/ui-format";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { ReportLogos } from "@/components/ReportLogos";
import { ui, sp } from "@/components/ui";
import { useT, useLocale } from "@/i18n/useT";

interface ProgramItem {
  time: string;
  icon: string;
  titleAr: string;
}

interface BusStudent {
  studentId: string;
  emergencyPhone: string;
  notes: string | null;
}

interface BusData {
  event: {
    nameAr: string;
    place: string;
    departureAt: string;
    meetingPoint: string | null;
    supervisorNames: string[];
    program: ProgramItem[];
  };
  students: BusStudent[];
}

const TZ = "Asia/Riyadh";

function fmt(iso: string, locale: Locale) {
  return new Date(iso).toLocaleString(INTL[locale], {
    timeZone: TZ, day: "numeric", month: "long", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

export default function BusListPage() {
  const locale = useLocale();
  const { comma } = useFormat();
  const t = useT("events");
  const { id: eventMetaId } = useParams<{ id: string }>();
  const [data, setData] = useState<BusData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data: { session } } = await supabaseBrowser().auth.getSession();
    const token = session?.access_token;
    if (!token) { window.location.href = "/login"; return; }
    const res = await fetch(
      `/api/events/admin?eventMetaId=${encodeURIComponent(eventMetaId)}&bus=1`,
      { headers: { authorization: `Bearer ${token}` } },
    );
    if (!res.ok) { setErr(t("busListErrFetch")); return; }
    const json = (await res.json()) as { list: BusData };
    setData(json.list);
  }, [eventMetaId, t]);

  useEffect(() => { void load(); }, [load]);

  if (err) return <p style={{ padding: "2rem", fontFamily: ui.font, color: ui.color.danger }}>{err}</p>;
  if (!data) return <p style={{ padding: "2rem", fontFamily: ui.font, color: ui.color.muted }}>{t("busListLoading")}</p>;

  const { event, students } = data;

  return (
    <div style={{ fontFamily: ui.font, padding: "2rem", maxWidth: 900, margin: "0 auto" }}>
      <ReportLogos />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: sp(5) }}>
        <h1 style={{ margin: 0, fontSize: ui.text.xl, fontWeight: 700 }}>
          {event.nameAr} — {t("busListPageTitle")}
        </h1>
        <button
          onClick={() => window.print()}
          style={{
            cursor: "pointer", padding: `${sp(2)} ${sp(5)}`, borderRadius: ui.radius.md,
            border: `1px solid ${ui.color.border}`, fontFamily: ui.font, fontSize: ui.text.xs,
            background: ui.color.surface,
          }}
        >
          {t("busListPrint")}
        </button>
      </div>

      <div style={{ marginBottom: sp(5), fontSize: ui.text.xs, color: ui.color.muted, lineHeight: 1.8 }}>
        <div>{event.place} · {fmt(event.departureAt, locale)}</div>
        {event.meetingPoint && <div>{t("busListMeetingPoint")} {event.meetingPoint}</div>}
        {event.supervisorNames.length > 0 && <div>{t("busListSupervisors")} {event.supervisorNames.join(comma)}</div>}
      </div>

      {event.program.length > 0 && (
        <div style={{ marginBottom: sp(5) }}>
          <h2 style={{ fontSize: ui.text.base, fontWeight: 700, marginBottom: sp(2) }}>{t("programHeading")}</h2>
          <table style={{ borderCollapse: "collapse", fontSize: ui.text.xs }}>
            <tbody>
              {event.program.map((p, i) => (
                <tr key={i}>
                  <td style={{ padding: `${sp(1)} ${sp(3)} ${sp(1)} ${sp(1)}`, fontWeight: 600, whiteSpace: "nowrap", border: `1px solid ${ui.color.border}` }}>{p.time}</td>
                  <td style={{ padding: `${sp(1)} ${sp(3)}`, textAlign: "center", border: `1px solid ${ui.color.border}` }}>{p.icon}</td>
                  <td style={{ padding: `${sp(1)} ${sp(3)}`, border: `1px solid ${ui.color.border}` }}>{p.titleAr}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 style={{ fontSize: ui.text.base, fontWeight: 700, marginBottom: sp(2) }}>
        {fill(t("busListCount"), { n: students.length })}
      </h2>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ui.text.xs }}>
        <thead>
          <tr style={{ background: ui.color.surface }}>
            {[t("busListColNum"), t("busListColStudent"), t("busListColPhone"), t("busListColNotes")].map((h) => (
              <th key={h} style={{ padding: `${sp(2)} ${sp(3)}`, textAlign: "right", fontWeight: 700, border: `1px solid ${ui.color.border}` }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {students.map((s, i) => (
            <tr key={s.studentId} style={{ background: i % 2 === 0 ? "transparent" : ui.color.surface }}>
              <td style={{ padding: `${sp(2)} ${sp(3)}`, border: `1px solid ${ui.color.border}` }}>{i + 1}</td>
              <td style={{ padding: `${sp(2)} ${sp(3)}`, border: `1px solid ${ui.color.border}` }}>{s.studentId.slice(0, 8)}</td>
              <td style={{ padding: `${sp(2)} ${sp(3)}`, border: `1px solid ${ui.color.border}`, direction: "ltr" }}>{s.emergencyPhone}</td>
              <td style={{ padding: `${sp(2)} ${sp(3)}`, border: `1px solid ${ui.color.border}` }}>{s.notes ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
