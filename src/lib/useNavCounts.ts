"use client";

import { useEffect, useState } from "react";

import type { TabCount } from "@/server/nav-counts";
import type { AdminMode } from "./admin-mode";
import { apiFetch } from "./api-fetch";

type Counts = Record<string, TabCount>;
const NONE: Counts = {};
const CHANGED = "albrrak:changed";
const FRESH_MS = 60_000;

// يبقى بين الصفحات: العدد السابق يظهر فوراً، ثمّ يُحدَّث.
const kept = new Map<string, { counts: Counts; at: number }>();

/** كلّ حفظٍ ناجح في أيّ صفحةٍ يُنبّه الأعداد، بأيّ طريقةٍ أرسلته الصفحة. */
let watching = false;
function watchChanges(): void {
  if (watching) return;
  watching = true;
  const send = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const res = await send(input, init);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const url = input instanceof Request ? input.url : String(input);
    if (res.ok && method !== "GET" && /^(https?:\/\/[^/]+)?\/api\//.test(url) && new URL(url, location.href).origin === location.origin) window.dispatchEvent(new Event(CHANGED));
    return res;
  };
}

/** أعداد تبويبات المدخل النشط. تُطلب بعد عرض الصفحة، وبعد كلّ إجراء، وعند العودة إليها. وإن تعذّرت فلا أعداد. */
export function useNavCounts(path: string | null, mode?: AdminMode): Counts {
  const key = path && `${mode ?? ""}:${path}`;
  const [shown, setShown] = useState<{ key: string; counts: Counts } | null>(null);

  useEffect(() => {
    if (!key || !path) return;
    watchChanges();
    // تبويبات المدخل الواحد تشترك في الأعداد نفسها.
    const known = kept.get(key) ?? [...kept].find(([k, v]) => k.startsWith(`${mode ?? ""}:`) && path in v.counts)?.[1];
    if (known) setShown({ key, counts: known.counts });

    let on = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      const res = await apiFetch(`/api/nav-counts?path=${encodeURIComponent(path)}${mode ? `&mode=${mode}` : ""}`).catch(() => null);
      const counts = res?.ok ? ((await res.json().catch(() => null)) as { counts?: Counts } | null)?.counts : null;
      if (!counts) return;
      kept.clear(); // المفتاح الواحد يكفي، ولا يبقى قديمٌ بعد إجراء.
      kept.set(key, { counts, at: Date.now() });
      if (on) setShown({ key, counts });
    };
    const soon = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => void load(), ms); };
    const stale = () => Date.now() - (kept.get(key)?.at ?? 0) > FRESH_MS;
    const changed = () => soon(500);
    const back = () => { if (document.visibilityState === "visible" && stale()) soon(0); };
    soon(250);
    window.addEventListener(CHANGED, changed);
    document.addEventListener("visibilitychange", back);
    return () => { on = false; clearTimeout(timer); window.removeEventListener(CHANGED, changed); document.removeEventListener("visibilitychange", back); };
  }, [key, path, mode]);

  return shown && shown.key === key ? shown.counts : NONE;
}
