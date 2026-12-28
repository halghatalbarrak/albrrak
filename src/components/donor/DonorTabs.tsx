"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useT } from "@/i18n/useT";
import s from "./paper.module.css";

const TABS = [["/admin/donor", "tabImpact"], ["/admin/donor/needs", "tabNeeds"], ["/bidder", "tabBaydar"]] as const;

/** تبويبات المانح أسفل صفحاته. `alone`: في صفحةٍ ليست ورقته (البيدر). */
export function DonorTabs({ alone }: { alone?: boolean }) {
  const t = useT("impact"), path = usePathname();
  return (
    <nav className={`${s.tabs} ${alone ? s.alone : ""}`} data-testid="donor-tabs">
      {TABS.map(([href, key]) => <Link key={href} href={href} prefetch={false} aria-current={path === href ? "page" : undefined}>{t(key)}</Link>)}
    </nav>
  );
}
