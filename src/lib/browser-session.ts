import { supabaseBrowser } from "./supabase-browser";

const KEY = /^sb-.+-auth-token$/;
const keys = () => Object.keys(localStorage).filter((k) => KEY.test(k));
export const isSessionKey = (k: string | null): boolean => !!k && KEY.test(k);
export const hasSession = (): boolean => { try { return keys().length > 0; } catch { return true; } };

/** يرفع الجلسة من هذا المتصفّح وحده دون إبطالها في الخادم، فتعود كما هي عند الخروج من وضع الطالب. */
export async function forgetSession(): Promise<void> {
  await supabaseBrowser().auth.stopAutoRefresh();
  try { navigator.serviceWorker?.controller?.postMessage({ type: "clearApi" }); } catch { /* لا بأس */ }
  for (const k of keys()) localStorage.removeItem(k);
}
