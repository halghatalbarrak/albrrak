import { forgetSession } from "@/lib/browser-session";
import { supabaseBrowser } from "@/lib/supabase-browser";

/**
 * تسجيل الخروج من هذا الجهاز وحده ثمّ صفحة الدخول. (كان يُنهي جلسات الحساب في كلّ أجهزته.)
 * وتُرفع الجلسة من المتصفّح ولو تعذّر الخادم، فلا يعود إليها من يفتح الجهاز بعده.
 */
export async function signOut(): Promise<void> {
  await supabaseBrowser().auth.signOut({ scope: "local" }).catch(() => null);
  await forgetSession();
  window.location.href = "/login";
}
