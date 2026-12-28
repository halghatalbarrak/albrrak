"use client";

import { DonorTabs } from "@/components/donor/DonorTabs";
import { Hadith, Paper } from "@/components/donor/Paper";
import s from "@/components/donor/paper.module.css";
import { NeedsList } from "@/components/needs/NeedsList";
import { AppShell } from "@/components/ui";
import { useT } from "@/i18n/useT";
import { useMe } from "@/lib/useMe";

/** احتياجات الحلقات عند المانح. */
export default function DonorNeedsPage() {
  const t = useT("impact"), tn = useT("needs");
  const { me } = useMe();
  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/donor/needs" title={tn("title")} noHero>
      <div className={s.sheet}>
        <Paper title={tn("title")} sub={tn("sub")}><NeedsList /><Hadith text={t("hadithGuide")} by={t("hadithGuideBy")} /></Paper>
        <DonorTabs />
      </div>
    </AppShell>
  );
}
