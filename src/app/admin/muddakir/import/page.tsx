"use client";

import { useRef, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { useMe } from "@/lib/useMe";
import { AppShell, Card, Button, Table, Tabs, muddakirTabs, ui, sp, type Column } from "@/components/ui";
import { tMuddakir } from "@/i18n/ar/muddakir";

// صفحة استيراد الحفّاظ من Excel — مدير البرنامج فقط. لا تُخزَّن الأسماء في النتيجة.

interface ImportRow { row: number; name: string; status: "ok" | "skipped"; reason?: string }
interface ImportResult { saved: number; skipped: number; results: ImportRow[] }

async function token(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

const TEMPLATE_HEADERS = ["name", "phone", "birthDate", "track", "supervisorId", "stage", "startPage"];
const TEMPLATE_EXAMPLE = ["أحمد محمد", "966501234567", "2005-01-15", "1", "sup-id-here", "3", "150"];

function downloadTemplate() {
  const csvLines = [TEMPLATE_HEADERS.join(","), TEMPLATE_EXAMPLE.join(",")];
  const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "muddakir-import-template.csv"; a.click();
  URL.revokeObjectURL(url);
}

export default function MuddakirImportPage() {
  const { me } = useMe();
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<"idle" | "running" | "done" | "error">("idle");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function runImport() {
    const file = fileRef.current?.files?.[0];
    if (!file) { setMsg(tMuddakir("importNoFile")); return; }
    setStatus("running"); setMsg(null); setResult(null);
    const t = await token();
    if (!t) { setMsg("تحتاج دخولاً."); setStatus("error"); return; }
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/muddakir/import", { method: "POST", headers: { authorization: `Bearer ${t}` }, body: form });
    if (res.ok) {
      setResult((await res.json()) as ImportResult);
      setStatus("done");
    } else {
      const j = (await res.json()) as { error?: string };
      setMsg(j.error ?? tMuddakir("genericError")); setStatus("error");
    }
  }

  const columns: Column<ImportRow>[] = [
    { key: "row", header: tMuddakir("importRow"), cell: (r) => String(r.row) },
    { key: "status", header: tMuddakir("reqStatus"), cell: (r) => r.status === "ok" ? "✓" : "✕" },
    { key: "reason", header: tMuddakir("importReason"), cell: (r) => r.reason ?? "—" },
  ];

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff ?? []} isHafiz={me?.isMuddakirHafiz} userName={me?.name} activeHref="/admin/muddakir"
      title={tMuddakir("importTitle")}
      crumbs={[{ label: tMuddakir("crumbHome"), href: "/" }, { label: tMuddakir("crumbAdmin") }, { label: "مُدَّكِر", href: "/admin/muddakir" }, { label: tMuddakir("importTitle") }]}>
      {(me?.roles ?? []).some((r) => r === "SUPER_ADMIN" || r === "CIRCLE_MANAGER") && <Tabs items={muddakirTabs} />}

      <Card style={{ padding: sp(4), marginBottom: sp(4), display: "flex", flexDirection: "column", gap: sp(3) }}>
        <p style={{ margin: 0, fontSize: ui.text.xs }}>
          {tMuddakir("enrollStartPageHint")}
        </p>
        <Button type="button" size="sm" variant="ghost" onClick={downloadTemplate}>
          {tMuddakir("importDownloadTemplate")} (CSV)
        </Button>
        <div style={{ display: "flex", gap: sp(2), alignItems: "center", flexWrap: "wrap" }}>
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" style={{ fontSize: ui.text.xs }} aria-label={tMuddakir("importUpload")} />
          <Button type="button" size="sm" disabled={status === "running"} onClick={() => void runImport()}>
            {status === "running" ? tMuddakir("importRunning") : tMuddakir("importUpload")}
          </Button>
        </div>
        {msg && <p style={{ color: ui.color.danger, margin: 0, fontSize: ui.text.xs }}>{msg}</p>}
      </Card>

      {result && (
        <>
          <p style={{ color: ui.color.success, fontSize: ui.text.xs, margin: `0 0 ${sp(2)}` }}>
            {tMuddakir("importDone")}: {tMuddakir("importSaved")} {result.saved} · {tMuddakir("importSkipped")} {result.skipped}
          </p>
          {result.results.some((r) => r.status === "skipped") && (
            <>
              <h3 style={{ fontSize: ui.text.base, fontWeight: 700, margin: `${sp(2)} 0 ${sp(1)}` }}>{tMuddakir("importSkipped")}</h3>
              <Table
                columns={columns}
                rows={result.results.filter((r) => r.status === "skipped")}
                empty="لا صفوف مرفوضة"
              />
            </>
          )}
        </>
      )}
    </AppShell>
  );
}
