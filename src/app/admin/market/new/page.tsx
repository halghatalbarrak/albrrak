"use client";

import { useMe } from "@/lib/useMe";
import { AppShell } from "@/components/ui";
import { useT } from "@/i18n/useT";
import { MarketForm, LIST } from "../shared";

export default function NewMarketItemPage() {
  const t = useT("market");
  const { me } = useMe();
  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/market"
      title={t("newPageTitle")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("crumbBaydar"), href: LIST }, { label: t("crumbNew") }]}>
      <MarketForm initial={null} />
    </AppShell>
  );
}
