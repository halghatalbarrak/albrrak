"use client";

import { sp, ui } from "./tokens";

/** شريطٌ تحذيريٌّ ثابتٌ يظهر في الوضع التجريبيّ — يغلق نفسه بزرّ إعادة الضبط. */
export function DemoBanner() {
  const changeRole = () => {
    document.cookie = "demo-role=; path=/; max-age=0";
    window.location.href = "/demo/login";
  };

  const reset = () => window.location.reload();

  return (
    <div
      role="status"
      style={{
        position: "sticky",
        top: 0,
        zIndex: 1000,
        background: "#FBBF24",
        color: "#78350F",
        fontFamily: ui.font,
        fontSize: ui.text.xs,
        fontWeight: 700,
        padding: `${sp(2)} ${sp(4)}`,
        display: "flex",
        alignItems: "center",
        gap: sp(3),
        justifyContent: "center",
        borderBottom: "2px solid #F59E0B",
      }}
    >
      <span>⚠ وضع تجريبي — بيانات وهميّة</span>
      <button
        onClick={changeRole}
        style={{
          background: "rgba(0,0,0,.12)",
          border: "none",
          borderRadius: ui.radius.md,
          padding: `${sp(1)} ${sp(3)}`,
          cursor: "pointer",
          fontFamily: ui.font,
          fontSize: ui.text.xs,
          fontWeight: 700,
          color: "#78350F",
        }}
      >
        تغيير الدور
      </button>
      <button
        onClick={reset}
        style={{
          background: "rgba(0,0,0,.08)",
          border: "none",
          borderRadius: ui.radius.md,
          padding: `${sp(1)} ${sp(3)}`,
          cursor: "pointer",
          fontFamily: ui.font,
          fontSize: ui.text.xs,
          fontWeight: 600,
          color: "#78350F",
        }}
      >
        إعادة ضبط
      </button>
    </div>
  );
}
