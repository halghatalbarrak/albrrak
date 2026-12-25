"use client";

import { useCallback } from "react";

import { PreviewStage } from "@/components/display/PreviewStage";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";

/** معاينة وليّ الأمر لشاشة ابنه. */
export default function HomePreviewPage() {
  const t = useT("homeScreen");
  const load = useCallback(() => apiFetch(`/api/guardian/screen?${new URLSearchParams({ child: new URLSearchParams(window.location.search).get("child") ?? "" })}`), []);
  return <PreviewStage load={load} home="/guardian/screen" note={t("previewNote")} />;
}
