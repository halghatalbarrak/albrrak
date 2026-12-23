"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { useMe } from "@/lib/useMe";
import { AppShell, Skeleton, ui, sp } from "@/components/ui";
import type { DashboardData } from "@/server/dashboard";

async function tok(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

export default function AdminHomePage() {
  const { me } = useMe();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const t = await tok();
      if (!t) { setErr("تحتاج دخولاً."); setLoading(false); return; }
      const res = await fetch("/api/admin/dashboard", { headers: { authorization: `Bearer ${t}` } });
      if (res.ok) setData((await res.json()) as DashboardData);
      else setErr("تعذّر تحميل البيانات.");
      setLoading(false);
    })();
  }, []);

  const kpis = data
    ? [
        { label: "الطلاب النشطون", value: data.students.length, href: "/admin/students" },
        { label: "حلقات اليوم", value: data.todayCircles.length, href: "/admin/circles" },
        { label: "يحتاج متابعة", value: data.followUp.length, href: "/admin/students" },
        { label: "متأخر في مُدَّكِر", value: data.muddakirFollowUp.length, href: "/admin/muddakir" },
      ]
    : [];

  const quickLinks = [
    { label: "الحلقات", href: "/admin/circles" },
    { label: "الطلاب", href: "/admin/students" },
    { label: "المستخدمون", href: "/admin/users" },
    { label: "الحضور", href: "/admin/attendance" },
    { label: "الموحّدة", href: "/admin/unified" },
    { label: "الحصاد", href: "/admin/hasad" },
    { label: "الأحداث", href: "/admin/events" },
    { label: "البيدر", href: "/admin/market" },
  ];

  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff} userName={me?.name}
      activeHref="/admin" title="لوحة الإدارة"
      crumbs={[{ label: "الرئيسة" }]}>

      {loading && (
        <div style={{ display: "flex", flexDirection: "column", gap: sp(3) }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: sp(3) }}>
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={80} />)}
          </div>
          <Skeleton height={200} />
        </div>
      )}

      {err && <p style={{ color: ui.color.danger }}>{err}</p>}

      {!loading && data && (
        <div style={{ display: "flex", flexDirection: "column", gap: sp(8) }}>

          {/* KPIs */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: sp(3) }}>
            {kpis.map((k) => (
              <Link key={k.label} href={k.href} style={{ textDecoration: "none" }}>
                <div style={{
                  background: ui.color.surface, border: `1px solid ${ui.color.border}`,
                  borderRadius: ui.radius.lg, padding: `${sp(4)} ${sp(3)}`, textAlign: "center",
                  transition: "box-shadow .15s",
                }}>
                  <div style={{ fontSize: ui.text.xxl, fontWeight: 700, color: ui.color.primary }}>{k.value}</div>
                  <div style={{ fontSize: ui.text.xs, color: ui.color.muted, marginTop: sp(1) }}>{k.label}</div>
                </div>
              </Link>
            ))}
          </div>

          {/* حلقات اليوم */}
          {data.todayCircles.length > 0 && (
            <section>
              <h2 style={{ fontSize: ui.text.lg, fontWeight: 700, margin: `0 0 ${sp(3)}` }}>حلقات اليوم</h2>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: sp(2) }}>
                {data.todayCircles.map((c) => (
                  <Link key={c.circleId} href={`/admin/circles/${c.circleId}`}
                    style={{ display: "block", padding: `${sp(3)} ${sp(4)}`,
                      background: ui.color.surface, border: `1px solid ${ui.color.border}`,
                      borderRadius: ui.radius.lg, textDecoration: "none", color: ui.color.text }}>
                    <div style={{ fontWeight: 700, fontSize: ui.text.base }}>{c.circleName}</div>
                    <div style={{ fontSize: ui.text.xs, color: ui.color.muted, marginTop: sp(1) }}>
                      {c.teacherName} · {c.present}/{c.total} حاضر
                    </div>
                    {!c.opened && (
                      <div style={{ fontSize: 12, color: "#d97706", marginTop: sp(1) }}>لم يُفتح بعد</div>
                    )}
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* يحتاج متابعة */}
          {data.followUp.length > 0 && (
            <section>
              <h2 style={{ fontSize: ui.text.lg, fontWeight: 700, margin: `0 0 ${sp(3)}` }}>
                يحتاج متابعة ({data.followUp.length})
              </h2>
              <div style={{ display: "flex", flexDirection: "column", gap: sp(1) }}>
                {data.followUp.slice(0, 15).map((s) => (
                  <div key={s.studentId} style={{
                    display: "flex", alignItems: "center", gap: sp(3),
                    padding: `${sp(2)} ${sp(3)}`, background: ui.color.surface,
                    border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.md,
                  }}>
                    <span style={{ flex: 1, fontSize: ui.text.base }}>{s.name}</span>
                    <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>{s.circleName}</span>
                    <div style={{ display: "flex", gap: sp(1), flexShrink: 0 }}>
                      {s.reasons.map((r) => (
                        <span key={r} style={{
                          fontSize: 11, background: `${ui.color.danger}18`,
                          color: ui.color.danger, borderRadius: 999, padding: "2px 7px", whiteSpace: "nowrap",
                        }}>{r}</span>
                      ))}
                    </div>
                  </div>
                ))}
                {data.followUp.length > 15 && (
                  <p style={{ fontSize: ui.text.xs, color: ui.color.muted, margin: 0 }}>
                    + {data.followUp.length - 15} آخرون
                  </p>
                )}
              </div>
            </section>
          )}

          {/* روابط سريعة */}
          <section>
            <h2 style={{ fontSize: ui.text.lg, fontWeight: 700, margin: `0 0 ${sp(3)}` }}>إدارة</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))", gap: sp(2) }}>
              {quickLinks.map((link) => (
                <Link key={link.href} href={link.href}
                  style={{
                    display: "block", padding: `${sp(3)} ${sp(4)}`, textAlign: "center",
                    background: ui.color.surface, border: `1px solid ${ui.color.border}`,
                    borderRadius: ui.radius.lg, textDecoration: "none",
                    color: ui.color.text, fontSize: ui.text.base, fontWeight: 600,
                  }}>
                  {link.label}
                </Link>
              ))}
            </div>
          </section>

        </div>
      )}
    </AppShell>
  );
}
