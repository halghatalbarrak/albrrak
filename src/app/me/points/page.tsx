"use client";

import { PointsStatement } from "@/components/points/PointsStatement";
import { AppShell } from "@/components/ui";
import { useT } from "@/i18n/useT";
import { useMe } from "@/lib/useMe";

export default function MyPointsPage() {
  const { me } = useMe();
  const t = useT("points");
  return (
    <AppShell roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff ?? []} isHafiz={me?.isMuddakirHafiz} userName={me?.name} activeHref="/me"
      title={t("title")} crumbs={[{ label: t("home"), href: "/" }, { label: t("title") }]}>
      <PointsStatement />
    </AppShell>
  );
}
