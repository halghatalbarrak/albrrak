import { supabaseBrowser } from "./supabase-browser";

const KEY = /^sb-.+-auth-token$/;
const keys = () => Object.keys(localStorage).filter((k) => KEY.test(k));
export const isSessionKey = (k: string | null): boolean => !!k && KEY.test(k);
/** `unknown`: الجواب حين يمنع المتصفّح التخزين. */
export const hasSession = (unknown = true): boolean => { try { return keys().length > 0; } catch { return unknown; } };

/** يرفع الجلسة من هذا المتصفّح وحده دون إبطالها في الخادم، فتعود كما هي عند الخروج من وضع الطالب. */
export async function forgetSession(): Promise<void> {
  await supabaseBrowser().auth.stopAutoRefresh();
  // كاش الـAPI في الـService Worker (خطّة المُدَّكِر المخزَّنة): لا يراها الداخل بعده.
  try { navigator.serviceWorker?.controller?.postMessage({ type: "clearApi" }); } catch { /* لا بأس */ }
  for (const k of keys()) localStorage.removeItem(k);
}
