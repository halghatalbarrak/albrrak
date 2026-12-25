"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import m from "@/components/ui/manage.module.css";
import { apiFetch } from "@/lib/api-fetch";
import { useSide } from "@/lib/useAdminMode";
import { fill, num } from "@/lib/ui-format";
import { useLocale, useT } from "@/i18n/useT";
import type { AbsenceReview } from "@/server/absence-review";

/** «سجلّات غيابٍ تنتظر مراجعتك»: تظهر ما دام في الكشف منتظرٌ، وتختفي بعد حسمه. */
export function AbsenceReviewBanner() {
  const t = useT("attendance");
  const locale = useLocale();
  const { base, q } = useSide();
  const [pending, setPending] = useState(0);
  useEffect(() => {
    let live = true;
    void (async () => {
      const res = await apiFetch(`/api/attendance/review${q}`).catch(() => null);
      const data = res?.ok ? ((await res.json().catch(() => null)) as AbsenceReview | null) : null;
      if (live) setPending(data?.pending ?? 0);
    })();
    return () => { live = false; };
  }, [q]);
  if (!pending) return null;
  return (
    <p className={m.note} data-testid="absence-review-banner" style={{ marginBottom: 12 }}>
      {fill(t("reviewBanner"), { n: num(pending, locale) })}{" "}
      <Link href={`${base}/attendance/review`} className={m.btn} style={{ minHeight: 44 }}>{t("reviewOpen")}</Link>
    </p>
  );
}
