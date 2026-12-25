"use client";

import { apiFetch } from "@/lib/api-fetch";

/** نداءٌ ونتيجته: البيانات، أو نصّ الخطأ من الخادم بلغة القارئ (null إن لم يصل). */
export async function call<T>(url: string, init: { method?: string; body?: unknown } = {}): Promise<{ data: T; error?: undefined } | { data: null; error: string | null }> {
  const res = await apiFetch(url, init).catch(() => null);
  if (res?.status === 401 && !res.body) window.location.href = "/login"; // لا جلسة أصلاً (الردّ المحلّيّ في apiFetch)
  const j = (await res?.json().catch(() => null)) as (T & { error?: string }) | null | undefined;
  return res?.ok && j ? { data: j } : { data: null, error: j?.error ?? null };
}

export interface Fruit { id: string; nameAr: string; descriptionAr?: string; imageUrl: string | null; imageUrls?: string[]; pricePoints: number; stock: number | null; categoryId?: string | null; category?: string | null }
