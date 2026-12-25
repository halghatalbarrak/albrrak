import { supabaseBrowser } from "./supabase-browser";

const KEY = /^sb-.+-auth-token$/;
const keys = () => Object.keys(localStorage).filter((k) => KEY.test(k));
export const isSessionKey = (k: string | null): boolean => !!k && KEY.test(k);
<<<<<<< HEAD
/** `unknown`: الجواب حين يمنع المتصفّح التخزين. */
export const hasSession = (unknown = true): boolean => { try { return keys().length > 0; } catch { return unknown; } };
=======
export const hasSession = (): boolean => { try { return keys().length > 0; } catch { return true; } };
>>>>>>> origin/main

/** يرفع الجلسة من هذا المتصفّح وحده دون إبطالها في الخادم، فتعود كما هي عند الخروج من وضع الطالب. */
export async function forgetSession(): Promise<void> {
  await supabaseBrowser().auth.stopAutoRefresh();
<<<<<<< HEAD
  // كاش الـAPI في الـService Worker (خطّة المُدَّكِر المخزَّنة): لا يراها الداخل بعده.
=======
>>>>>>> origin/main
  try { navigator.serviceWorker?.controller?.postMessage({ type: "clearApi" }); } catch { /* لا بأس */ }
  for (const k of keys()) localStorage.removeItem(k);
}
