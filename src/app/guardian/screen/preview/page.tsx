"use client";

import { useCallback } from "react";

import { PreviewStage } from "@/components/display/PreviewStage";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";

/** معاينة وليّ الأمر لشاشة أبنائه. */
export default function HomePreviewPage() {
  const t = useT("homeScreen");
  const load = useCallback(() => apiFetch("/api/guardian/screen?preview"), []);
  return <PreviewStage load={load} home="/guardian/screen" note={t("previewNote")} />;
}
