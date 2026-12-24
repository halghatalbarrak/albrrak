"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-fetch";

/** يجلب المسار، ويُبقي البيانات السابقة ظاهرةً ريثما يصل الجديد. */
export function useLoad<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    setState("loading");
    void (async () => {
      const res = await apiFetch(url).catch(() => null);
      const json = res?.ok ? ((await res.json().catch(() => null)) as T | null) : null;
      if (!live) return;
      if (json) setData(json);
      setState(json ? "ready" : "failed");
    })();
    return () => { live = false; };
  }, [url, turn]);
  return { data, state, retry: useCallback(() => setTurn((x) => x + 1), []) };
}
