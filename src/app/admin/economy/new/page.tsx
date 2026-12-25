"use client";

import { useMe } from "@/lib/useMe";
import { AppShell } from "@/components/ui";
import { EconomyForm, LIST } from "../shared";
import { useT } from "@/i18n/useT";

export default function NewEconomyItemPage() {
  const { me } = useMe();
  const tEco = useT("economy");
  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/economy"
      title={tEco("newTitle")}
      crumbs={[{ label: tEco("crumbHome"), href: "/" }, { label: tEco("crumbAdmin") }, { label: tEco("crumbPoints"), href: LIST }, { label: tEco("crumbNew") }]}>
      <EconomyForm initial={null} />
    </AppShell>
  );
}
