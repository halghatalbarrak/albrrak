"use client";

import { supabaseBrowser } from "./supabase-browser";

/** نداءٌ لواجهةٍ محميّة برمز الجلسة الحاليّة. `body` كائنٌ يُرسَل JSON. بلا جلسة ⟵ ردٌّ ٤٠١ محلّيّ، إلّا في شاشة الطالب: جهازه يُعرَف بكوكيه. */
export async function apiFetch(url: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  if (!session && window.location.pathname !== "/kid") return new Response(null, { status: 401 });
  return fetch(url, {
    method: init.method ?? "GET",
    headers: { ...(session ? { authorization: `Bearer ${session.access_token}` } : {}), ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
}
