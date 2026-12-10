"use client";

import { useEffect, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase-browser";

export interface MeInfo { name: string; roles: string[]; userId?: string; phone?: string | null; muddakirStaff?: string[]; isMuddakirHafiz?: boolean; impersonating?: boolean }

// طلبٌ واحد في العمر — مشاركٌ بين كل مكوّناتٍ تستدعي useMe() في نفس التحميل.
let _cache: { data: MeInfo | null; ts: number } | null = null;
let _inflight: Promise<MeInfo | null> | null = null;
const TTL = 60_000;

function getDemoRoleFromCookie(): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(/demo-role=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

function getOrFetch(): Promise<MeInfo | null> {
  const now = Date.now();
  if (_cache && now - _cache.ts < TTL) return Promise.resolve(_cache.data);
  if (_inflight) return _inflight;

  // وضع التجربة: يعمل فقط حين يكون NEXT_PUBLIC_DEMO_MODE=1 في البنية — لا بكوكي وحده.
  // بلا هذا الحارس: كوكي يدوي على الإنتاج يُعطّل الدخول الحقيقي.
  const demoRole =
    process.env.NEXT_PUBLIC_DEMO_MODE === "1" ? getDemoRoleFromCookie() : null;
  if (demoRole) {
    _inflight = fetch("/api/demo/me")
      .then((r) => (r.ok ? (r.json() as Promise<MeInfo>) : null))
      .then((data) => { _cache = { data, ts: Date.now() }; return data; })
      .catch(() => null)
      .finally(() => { _inflight = null; });
    return _inflight;
  }

  _inflight = supabaseBrowser()
    .auth.getSession()
    .then(async ({ data: { session } }) => {
      if (!session) return null;
      const res = await fetch("/api/me", { headers: { authorization: `Bearer ${session.access_token}` } });
      return res.ok ? (res.json() as Promise<MeInfo>) : null;
    })
    .then((data) => { _cache = { data, ts: Date.now() }; return data; })
    .catch(() => null)
    .finally(() => { _inflight = null; });
  return _inflight;
}

export function useMe(): { me: MeInfo | null; loading: boolean } {
  const [me, setMe] = useState<MeInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void getOrFetch().then((data) => { setMe(data); setLoading(false); }).catch(() => setLoading(false));
  }, []);

  return { me, loading };
}
