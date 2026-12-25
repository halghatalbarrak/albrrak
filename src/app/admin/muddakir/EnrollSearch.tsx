"use client";

import { useEffect, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { Button, Input, ui, sp } from "@/components/ui";
import { useT } from "@/i18n/useT";

export interface Enrollable { studentId: string; name: string; circleName: string | null }
interface Found { results: Enrollable[]; more: boolean }

async function ask(body: { q: string } | { studentId: string }): Promise<Found | null> {
  try {
    const { data: { session } } = await supabaseBrowser().auth.getSession();
    const res = await fetch("/api/muddakir/enrollable", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${session?.access_token ?? ""}` },
      body: JSON.stringify(body),
    });
    return res.ok ? ((await res.json()) as Found) : null;
  } catch { return null; }
}

const note: React.CSSProperties = { margin: 0, color: ui.color.muted, fontSize: ui.text.xs };

/** بحثٌ عن طالبٍ من الحلقات لإلحاقه: الخادم وحده يعرف القائمة، ولا يُرسل منها إلا ما طابق. */
export function EnrollSearch({ studentId, onSelect }: { studentId: string; onSelect: (id: string) => void }) {
  const tMuddakir = useT("muddakir");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found | "error" | null>(null);
  const [selected, setSelected] = useState<Enrollable | null>(null);

  // فُتح النموذج من صفحة الطلبات: المعرّف معلومٌ والاسم يُجلب.
  useEffect(() => {
    if (!studentId || selected?.studentId === studentId) return;
    let live = true;
    void ask({ studentId }).then((r) => { if (live) setSelected(r?.results[0] ?? { studentId, name: tMuddakir("enrollNameUnknown"), circleName: null }); });
    return () => { live = false; };
  }, [studentId, selected, tMuddakir]);

  // يُلغى جواب ما كُتب قبلُ، فلا تحلّ نتيجةٌ قديمةٌ محلّ الأحدث.
  useEffect(() => {
    setFound(null);
    if (q.trim().length < 3) return;
    let live = true;
    const timer = setTimeout(() => void ask({ q }).then((r) => { if (live) setFound(r ?? "error"); }), 300);
    return () => { live = false; clearTimeout(timer); };
  }, [q]);

  if (studentId)
    return (
      <div data-testid="enroll-selected" style={{ display: "flex", alignItems: "center", gap: sp(2), flexWrap: "wrap", width: "100%" }}>
        <strong>{selected?.studentId === studentId ? selected.name : tMuddakir("loading")}</strong>
        {selected?.studentId === studentId && selected.circleName && <span style={note}>{selected.circleName}</span>}
        <Button type="button" size="sm" variant="ghost" onClick={() => { onSelect(""); setQ(""); }}>{tMuddakir("enrollChange")}</Button>
      </div>
    );

  return (
    <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: sp(2) }}>
      <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={tMuddakir("enrollFromCircles")}
        placeholder={tMuddakir("enrollSearchHint")} autoComplete="off" style={{ width: "100%", maxWidth: 480 }} />
      <div data-testid="enroll-results" aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: sp(1), maxWidth: 480 }}>
        {found === "error" && <p style={{ ...note, color: ui.color.danger }}>{tMuddakir("genericError")}</p>}
        {found && found !== "error" && (
          <>
            {found.results.map((s) => (
              <Button key={s.studentId} type="button" variant="ghost" onClick={() => { setSelected(s); onSelect(s.studentId); }}
                style={{ justifyContent: "flex-start", textAlign: "start", gap: sp(2) }}>
                {s.name}{s.circleName && <span style={note}>{s.circleName}</span>}
              </Button>
            ))}
            {found.results.length === 0 && <p style={note}>{tMuddakir("enrollNoMatch")}</p>}
            {found.more && <p style={note}>{tMuddakir("enrollMore")}</p>}
          </>
        )}
      </div>
    </div>
  );
}
