"use client";

import Link from "next/link";
import { Arrow } from "@/components/ui/Arrow";
import { useT } from "@/i18n/useT";
import s from "./points.module.css";

/** زرّ «كشف نقاطي». `child`: كشف ابنٍ لوليّه. */
export function PointsLink({ child }: { child?: string }) {
  const t = useT("points");
  return <Link href={child ? `/guardian/points?child=${encodeURIComponent(child)}` : "/me/points"} className={s.link} data-testid="points-link">{t(child ? "openChild" : "open")}<Arrow /></Link>;
}
