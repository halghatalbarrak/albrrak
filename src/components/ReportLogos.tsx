"use client";

import Image from "next/image";
import { useT } from "@/i18n/useT";
import { LOGO_SOURCES } from "@/lib/report-logos";
import s from "./report-logos.module.css";

/** شعارا «تعلّم» والبراك أعلى التقرير. ‎`print`‎: للورق وحده، ويختفي إن كان في الصفحة شعارا تقريرها. */
export function ReportLogos({ print }: { print?: boolean }) {
  const t = useT("reports"), ta = useT("appshell");
  return (
    <div className={`${s.logos} ${print ? s.print : ""}`} data-report-logos={print ? undefined : ""} data-testid={print ? "print-logos" : "report-logos"}>
      <Image src={LOGO_SOURCES[0]} alt={t("taallum")} width={217} height={114} unoptimized loading="eager" />
      <i aria-hidden />
      <Image src={LOGO_SOURCES[1]} alt={ta("brand")} width={329} height={233} loading="eager" />
    </div>
  );
}
