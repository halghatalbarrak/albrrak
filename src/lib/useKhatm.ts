"use client";

import { useEffect, useState } from "react";
import type { KhatmResult } from "@/server/estimate-khatm";
import { apiFetch } from "./api-fetch";

// القوائم تطلب بطاقات طلابها معاً: ما طُلب في اللحظة نفسها يُجلب بنداءٍ واحد.
type Answer = KhatmResult | "failed";
type Waiting = Map<string, ((k: Answer) => void)[]>;
const BATCH = 100;
let waiting: Waiting | null = null;

async function send(all: Waiting) {
  const ids = [...all.keys()];
  for (let i = 0; i < ids.length; i += BATCH) {
    const part = ids.slice(i, i + BATCH);
    const res = await apiFetch(`/api/khatm?ids=${part.map(encodeURIComponent).join(",")}`).catch(() => null);
    const got = res?.ok ? ((await res.json().catch(() => null)) as Record<string, KhatmResult> | null) : null;
    for (const id of part) for (const tell of all.get(id)!) tell(got?.[id] ?? "failed");
  }
}

export function fetchKhatm(id: string): Promise<Answer> {
  if (!waiting) {
    const mine: Waiting = (waiting = new Map());
    setTimeout(() => { waiting = null; void send(mine); }, 0);
  }
  const queue = waiting;
  return new Promise((resolve) => queue.set(id, [...(queue.get(id) ?? []), resolve]));
}

/** بطاقة طالبٍ («me»: صاحب الحساب). */
export function useKhatm(id: string | undefined): Answer | undefined {
  const [state, setState] = useState<{ id: string; khatm: Answer }>();
  useEffect(() => {
    if (!id) return;
    let live = true;
    void fetchKhatm(id).then((khatm) => { if (live) setState({ id, khatm }); });
    return () => { live = false; };
  }, [id]);
  return state && state.id === id ? state.khatm : undefined;
}
