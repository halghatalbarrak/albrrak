"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** لقائمةٍ يحلّ محلّها ما فُتح منها: المفتوح يبدأ من أعلاه، والرجوع إلى المكان نفسه في القائمة. */
export function useListPlace(open: boolean): void {
  const place = useRef(0), left = useRef(false);
  useLayoutEffect(() => {
    if (open) {
      left.current = true;
      window.scrollTo(0, 0);
      return;
    }
    if (left.current) window.scrollTo(0, place.current);
    left.current = false;
    const save = () => { place.current = window.scrollY; };
    save();
    window.addEventListener("scroll", save, { passive: true });
    return () => window.removeEventListener("scroll", save);
  }, [open]);
}

/**
 * لقائمةٍ يُفتح فيها عنصرٌ ويُغلق ما قبله: إن دفع الإغلاقُ العنصرَ المفتوح فوق الشاشة أُعيد إلى أعلاها.
 * يُعطى مفتاح ما فتحه المستخدم، ويوضع المرجع المُعاد على العنصر المفتوح.
 */
export function useOpenedInView<T extends HTMLElement>(key: string | null) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    if (key && ref.current && ref.current.getBoundingClientRect().top < 76) {
      ref.current.style.scrollMarginTop = "calc(var(--shell-top, 60px) + 20px)";
      ref.current.scrollIntoView({ block: "start" });
    }
  }, [key]);
  return ref;
}

/** المفتوح من القائمة محفوظٌ في الرابط، فزرّ الرجوع في الجوال يعيد إلى القائمة لا إلى الصفحة السابقة. */
export function useOpenInUrl(param: string) {
  const [id, setId] = useState<string | null>(null);
  const pushed = useRef(false);
  useEffect(() => {
    const read = () => { setId(new URLSearchParams(window.location.search).get(param)); pushed.current = false; };
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, [param]);
  const open = useCallback((next: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set(param, next);
    window.history.pushState(null, "", url);
    pushed.current = true;
    setId(next);
  }, [param]);
  const close = useCallback(() => {
    if (pushed.current) { window.history.back(); return; }
    const url = new URL(window.location.href);
    url.searchParams.delete(param);
    window.history.replaceState(null, "", url);
    setId(null);
  }, [param]);
  return { id, open, close };
}
