import { savedModeHome } from "./admin-mode";
import { hasSession } from "./browser-session";
import { landingAfterLogin, type HomeForInput } from "./home-for";
import { supabaseBrowser } from "./supabase-browser";

/** none: لا جلسة ⟵ النموذج. home: صفحته. offline: له جلسةٌ لم يتأكّد منها الآن ⟵ لا يُطلب منه دخول. refused: ردّها الخادم. */
export type Resumed = { kind: "home"; href: string } | { kind: "none" | "offline" | "refused" };

/**
 * يُدخل صاحب الجلسة المحفوظة صفحتَه. عند فتح التطبيق والشبكة لم تصل بعد يعجز التجديد، فتردّ المكتبة «لا جلسة»
 * والجلسة باقية: وهذا ما كان يُظهر نموذج الدخول لمن هو داخل.
 */
export async function resumeSession(): Promise<Resumed> {
  const { data: { session } } = await supabaseBrowser().auth.getSession().catch(() => ({ data: { session: null } }));
  if (!session) return { kind: hasSession(false) ? "offline" : "none" };
  const res = await fetch("/api/me", { headers: { authorization: `Bearer ${session.access_token}` } }).catch(() => null);
  if (!res || res.status >= 500) return { kind: "offline" };
  if (!res.ok) return { kind: "refused" };
  const me = (await res.json().catch(() => null)) as HomeForInput | null;
  return me ? { kind: "home", href: savedModeHome(me) ?? landingAfterLogin(me) } : { kind: "offline" };
}
