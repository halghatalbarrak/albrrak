"use client";

import { useT } from "@/i18n/useT";
import Link from "next/link";
import { ui, sp } from "@/components/ui";

const T = {
  code: "404",
  title: "notFoundTitle",
  body: "notFoundText",
  home: "backHome",
} as const;

export default function NotFound() {
  const tp = useT("pages");
  return (
    <div
      style={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: sp(4),
        fontFamily: ui.font,
        background: ui.color.bg,
        color: ui.color.text,
        padding: sp(8),
        textAlign: "center",
      }}
    >
      <span style={{ fontSize: "4rem", lineHeight: 1 }}>{T.code}</span>
      <h1 style={{ fontSize: ui.text.xl, fontWeight: 700, margin: 0 }}>{tp(T.title)}</h1>
      <p style={{ fontSize: ui.text.xs, color: ui.color.muted, margin: 0 }}>{tp(T.body)}</p>
      <Link
        href="/"
        style={{
          marginTop: sp(2),
          fontSize: ui.text.xs,
          color: ui.color.primary,
          textDecoration: "none",
          padding: `${sp(2)} ${sp(4)}`,
          border: `1px solid ${ui.color.primary}`,
          borderRadius: ui.radius.md,
        }}
      >
        {tp(T.home)}
      </Link>
    </div>
  );
}
