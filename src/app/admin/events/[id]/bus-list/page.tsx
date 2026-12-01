"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { AppShell, Button, ui, sp } from "@/components/ui";
import { useMe } from "@/lib/useMe";
import { eventsAr as t } from "@/i18n/ar/events";

interface BusRow {
  studentId: string;
  nameAsInId: string;
  emergencyPhone: string;
  notes: string | null;
}

async function tok(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

export default function BusListPage() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { me } = useMe();
  const eventName = searchParams.get("name") ?? "";

  const [rows, setRows] = useState<BusRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const token = await tok();
      if (!token) { router.push("/login"); return; }
      const res = await fetch(`/api/events/admin?eventMetaId=${encodeURIComponent(id)}&bus=1`, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (!res.ok) { setErr(t.busListErrFetch); return; }
      const data = (await res.json()) as { list: BusRow[] };
      setRows(data.list);
    })();
  }, [id, router]);

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name}
      activeHref="/admin/events" title={t.busListPageTitle}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: sp(4) }} className="no-print">
        <Button variant="ghost" onClick={() => router.back()}>{t.busListBtnBack}</Button>
        <Button onClick={() => window.print()}>{t.busListBtnPrint}</Button>
      </div>

      <div style={{ marginBottom: sp(4) }}>
        <h2 style={{ margin: 0, fontSize: ui.text.xl, fontWeight: 700 }}>{t.busListPageTitle}</h2>
        {eventName && (
          <p style={{ margin: `${sp(1)} 0 0`, color: ui.color.muted, fontSize: ui.text.xs }}>{eventName}</p>
        )}
      </div>

      {err && <p style={{ color: ui.color.danger }}>{err}</p>}
      {rows === null && !err && <p style={{ color: ui.color.muted }}>{t.busListLoading}</p>}
      {rows?.length === 0 && <p style={{ color: ui.color.muted }}>{t.busListEmpty}</p>}

      {rows && rows.length > 0 && (
        <>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ui.text.xs }}>
            <thead>
              <tr style={{ background: ui.color.surface }}>
                {[t.busListColNum, t.busListColName, t.busListColPhone, t.busListColNotes].map((h) => (
                  <th key={h} style={{ padding: sp(2), textAlign: "right", fontWeight: 700, borderBottom: `2px solid ${ui.color.border}` }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.studentId} style={{ borderBottom: `1px solid ${ui.color.border}` }}>
                  <td style={{ padding: sp(2), color: ui.color.muted, width: 40 }}>{i + 1}</td>
                  <td style={{ padding: sp(2), fontWeight: 600 }}>{r.nameAsInId}</td>
                  <td style={{ padding: sp(2), direction: "ltr", fontFamily: "monospace" }}>{r.emergencyPhone}</td>
                  <td style={{ padding: sp(2), color: ui.color.muted }}>{r.notes ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ marginTop: sp(3), fontSize: ui.text.xs, color: ui.color.muted }}>
            {t.busListTotal}{rows.length}
          </p>
        </>
      )}

      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { font-family: 'IBM Plex Sans Arabic', sans-serif; direction: rtl; }
        }
      `}</style>
    </AppShell>
  );
}
