import { useEffect, useState } from "react";

/** هل الشاشة ضيّقة؟ (بطاقاتٌ بدل الجدول) — يُركَّب أحد الشكلين لا كلاهما. */
export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 899px)");
    const read = () => setNarrow(mq.matches);
    read();
    mq.addEventListener("change", read);
    return () => mq.removeEventListener("change", read);
  }, []);
  return narrow;
}
