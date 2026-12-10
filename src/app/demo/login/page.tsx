"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { sp, ui } from "@/components/ui/tokens";

const ROLES = [
  { id: "SUPER_ADMIN",         label: "أدمن",           color: "#7C3AED", bg: "#EDE9FE" },
  { id: "CIRCLE_MANAGER",      label: "مشرف عام",       color: "#0369A1", bg: "#E0F2FE" },
  { id: "TEACHER",             label: "معلّم",          color: "#0F766E", bg: "#CCFBF1" },
  { id: "MUDDAKIR_MANAGER",    label: "مدير مُدّكِر",   color: "#B45309", bg: "#FEF3C7" },
  { id: "MUDDAKIR_SUPERVISOR", label: "مشرف مُدّكِر",   color: "#92400E", bg: "#FDE68A" },
  { id: "GUARDIAN",            label: "وليّ أمر",       color: "#166534", bg: "#DCFCE7" },
  { id: "STUDENT",             label: "طالب ١٣+",       color: "#1D4ED8", bg: "#DBEAFE" },
  { id: "NAMELESS",            label: "طالب بلا اسم",   color: "#6B7280", bg: "#F3F4F6" },
];

export default function DemoLoginPage() {
  const router = useRouter();
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const login = async (roleId: string) => {
    setLoading(roleId);
    setError(null);
    try {
      const res = await fetch("/api/demo/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: roleId }),
      });
      if (!res.ok) throw new Error("فشل تسجيل الدخول");
      router.push("/");
    } catch {
      setError("تعذّر تسجيل الدخول — تأكّد أنّ الوضع التجريبيّ مفعّل.");
      setLoading(null);
    }
  };

  return (
    <div
      dir="rtl"
      style={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        background: "#FBBF24",
        fontFamily: ui.font,
        padding: sp(4),
        gap: sp(6),
      }}
    >
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 36, marginBottom: sp(1) }}>⚠</div>
        <h1 style={{ margin: 0, fontSize: ui.text.xl, fontWeight: 800, color: "#78350F" }}>
          وضع تجريبيّ
        </h1>
        <p style={{ margin: `${sp(1)} 0 0`, fontSize: ui.text.xs, color: "#92400E" }}>
          ادخل كـ أحد الأدوار التالية — البيانات وهميّة
        </p>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: sp(3),
          width: "100%",
          maxWidth: 480,
        }}
      >
        {ROLES.map((r) => (
          <button
            key={r.id}
            onClick={() => login(r.id)}
            disabled={loading !== null}
            style={{
              background: r.bg,
              border: `2px solid ${r.color}`,
              borderRadius: ui.radius.lg,
              padding: `${sp(3)} ${sp(4)}`,
              cursor: loading ? "wait" : "pointer",
              fontFamily: ui.font,
              fontSize: ui.text.base,
              fontWeight: 700,
              color: r.color,
              opacity: loading && loading !== r.id ? 0.5 : 1,
              transition: "opacity .15s",
              textAlign: "center",
            }}
          >
            {loading === r.id ? "جارٍ…" : r.label}
          </button>
        ))}
      </div>

      {error && (
        <p style={{ color: "#7F1D1D", fontSize: ui.text.xs, background: "#FEE2E2", padding: `${sp(2)} ${sp(4)}`, borderRadius: ui.radius.md }}>
          {error}
        </p>
      )}
    </div>
  );
}
