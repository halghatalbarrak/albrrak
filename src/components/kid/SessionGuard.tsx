"use client";

import { useEffect } from "react";
import { hasSession, isSessionKey } from "@/lib/browser-session";

/** خرج الحساب من هذا المتصفّح ⟵ لا تبقى صفحته مفتوحةً في تبويبٍ آخر، ولا يعيدها زرّ الرجوع من الذاكرة. */
export function SessionGuard() {
  useEffect(() => {
    let had = hasSession();
    const shown = (e: PageTransitionEvent) => { if (e.persisted && had && !hasSession()) window.location.reload(); };
    const stored = (e: StorageEvent) => { if (isSessionKey(e.key)) { if (e.newValue === null) window.location.reload(); else had = true; } };
    window.addEventListener("pageshow", shown);
    window.addEventListener("storage", stored);
    return () => { window.removeEventListener("pageshow", shown); window.removeEventListener("storage", stored); };
  }, []);
  return null;
}
