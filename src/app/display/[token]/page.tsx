"use client";

import { useCallback } from "react";
import { useParams } from "next/navigation";

import { DisplayTv } from "@/components/display/DisplayTv";

// رابط الشاشة على التلفاز — عامٌّ بلا دخول (الرمز سرّيٌّ يُلغى ويُجدَّد من الإدارة).
export default function DisplayTvPage() {
  const token = String((useParams() as { token?: string }).token ?? "");
  const load = useCallback(() => fetch(`/api/display/${token}`, { cache: "no-store" }), [token]);
  return <DisplayTv load={load} />;
}
