"use client";

import { useCallback } from "react";

import { PreviewStage } from "@/components/display/PreviewStage";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";

/** استعراض المدير لإحدى الشاشات الأربع. لا يغيّر المعروض في المسجد. */
export default function DisplayPreviewPage() {
  const t = useT("display");
  const load = useCallback(() => {
    const q = new URLSearchParams(window.location.search);
    return apiFetch(`/api/admin/display/preview?${new URLSearchParams({ what: q.get("what") ?? "IMAGES", year: q.get("year") ?? "" })}`);
  }, []);
  return <PreviewStage load={load} home="/admin/display" note={t("previewNote")} />;
}
