"use client";

import { StudentBaydar } from "@/components/baydar/StudentBaydar";
import { AppShell } from "@/components/ui";
import { useT } from "@/i18n/useT";
import { useMe } from "@/lib/useMe";

/** متجر الطالب — هو «البيدر» نفسه؛ يبقى المسار للروابط القديمة. */
export default function MarketPage() {
  const t = useT("market");
  const { me } = useMe();
  return <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/bidder" title={t("crumbBaydar")}><StudentBaydar /></AppShell>;
}
