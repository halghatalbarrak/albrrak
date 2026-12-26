"use client";

import Link from "next/link";
import { useEffect } from "react";

import { useLocale, useT } from "@/i18n/useT";
import { fill, num } from "@/lib/ui-format";
import { useLoad } from "@/lib/useLoad";
import c from "./manage.module.css";

const EVERY_MS = 60_000;
const ADMIN = "/admin/muddakir/absence", HAFIZ = "/muddakir";

/** رسالةٌ جديدة في محادثة الموقوف، للإدارة وله، في أيّ صفحةٍ غير صفحتها. */
export function ChatAlert({ activeHref }: { activeHref?: string }) {
  const t = useT("listeners"), locale = useLocale();
  const { data, retry } = useLoad<{ admin: number; mine: number }>("/api/muddakir/quran-day/chat?alert=1");
  useEffect(() => {
    const wake = () => { if (document.visibilityState === "visible") retry(); };
    const timer = setInterval(wake, EVERY_MS);
    document.addEventListener("visibilitychange", wake);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", wake); };
  }, [retry]);
  const rows = [[ADMIN, data?.admin, "alertAdmin"], [HAFIZ, data?.mine, "alertMine"]] as const;
  return rows.map(([href, n, key]) => !!n && activeHref !== href && (
    <Link key={href} href={href} role="status" data-testid="chat-alert" className={`${c.btn} ${c.alertLine}`}>{fill(t(key), { n: num(n, locale) })}</Link>
  ));
}
