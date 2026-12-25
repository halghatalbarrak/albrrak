"use client";

import Link from "next/link";
import m from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";

/** للطالب من حسابه: الشاشة نفسها التي يراها من جهازه المربوط. */
export function SimpleScreenLink() {
  const t = useT("kid");
  return <p style={{ margin: "0 0 12px" }}><Link href="/kid" className={m.btn} style={{ minHeight: 44, display: "inline-flex", alignItems: "center" }}>{t("simple")}</Link></p>;
}
