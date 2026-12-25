// رمز ربط التلفاز الذي مسحه وليّ الأمر: يُحفظ في التبويب حتى يدخل حسابه ويختار ابنه.
const KEY = "albrrak.tvPair";
export const TV_PAIR_PAGE = "/guardian/screen";

export function heldPair(): string | null { try { return sessionStorage.getItem(KEY); } catch { return null; } }
export function holdPair(pair: string | null): void { try { if (pair) sessionStorage.setItem(KEY, pair); else sessionStorage.removeItem(KEY); } catch { /* التخزين ممنوع: يمسح الرمز ثانيةً */ } }
/** الرمز من عنوان QR، أو null إن كان لغير هذا الموقع. */
export function pairFrom(text: string): string | null {
  try {
    const u = new URL(text.trim(), window.location.origin);
    const pair = u.hash.slice(1);
    return u.pathname === TV_PAIR_PAGE && /^[\w-]{20,64}$/.test(pair) ? pair : null;
  } catch { return null; }
}
