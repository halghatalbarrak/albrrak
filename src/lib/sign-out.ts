import { supabaseBrowser } from "@/lib/supabase-browser";

/** تسجيل الخروج من هذا الجهاز ثمّ صفحة الدخول. */
export async function signOut(): Promise<void> {
  // يُمسح كاش الـAPI في الـService Worker (خطّة المُدَّكِر المخزَّنة) حتى لا يراها الداخل بعده.
  try { navigator.serviceWorker?.controller?.postMessage({ type: "clearApi" }); } catch { /* لا بأس */ }
  await supabaseBrowser().auth.signOut();
  window.location.href = "/login";
}
