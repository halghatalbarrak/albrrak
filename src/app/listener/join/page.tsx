"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { PasswordInput } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { emailVariants } from "@/lib/phone";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { fill } from "@/lib/ui-format";
import s from "./join.module.css";

const API = "/api/listener/join";
const KNOWN = ["listenerInviteInvalid", "listenerPhoneInvalid", "listenerPhoneHasAccount", "listenerStopped", "nameRequired", "passwordMinEight", "tooMany"];
type Phase = "checking" | "invalid" | "new" | "account" | "signed" | "done";

/** رابط تسجيل المسمّعين: حسابٌ جديد، أو دخولٌ بالحساب القائم ثمّ إضافة الدور إليه. */
export default function ListenerJoinPage() {
  const t = useT("listeners");
  const [token, setToken] = useState("");
  const [phase, setPhase] = useState<Phase>("checking");
  const [signedAs, setSignedAs] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const tok = new URLSearchParams(window.location.search).get("token") ?? "";
      setToken(tok);
      const ok = await fetch(`${API}?token=${encodeURIComponent(tok)}`).then((r) => r.ok).catch(() => false);
      if (!ok) { setPhase("invalid"); return; }
      const me = await apiFetch("/api/me").then((r) => (r.ok ? (r.json() as Promise<{ name: string }>) : null)).catch(() => null);
      setSignedAs(me?.name ?? "");
      setPhase(me ? "signed" : "new");
    })();
  }, []);

  /** يعرض سبب الرفض. ومن لرقمه حسابٌ يُنقل إلى الدخول به. */
  const refuse = async (res: Response | null) => {
    const key = ((await res?.json().catch(() => null)) as { key?: string } | null | undefined)?.key ?? "";
    if (key === "listenerInviteInvalid") { setPhase("invalid"); return; }
    if (key === "listenerPhoneHasAccount") { setPassword(""); setPhase("account"); }
    setError(t(KNOWN.includes(key) ? `e_${key}` : "e_other"));
  };
  const join = async () => {
    const res = await apiFetch(API, { method: "POST", body: { token } }).catch(() => null);
    if (res?.ok) window.location.href = "/listener"; else await refuse(res);
  };
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(null); try { await work(); } catch { setError(t("e_other")); } finally { setBusy(false); } };

  const register = () => run(async () => {
    const res = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, name, phone, password }) });
    if (res.ok) setPhase("done"); else await refuse(res);
  });
  const signIn = () => run(async () => {
    for (const email of emailVariants(phone)) {
      const { data, error: bad } = await supabaseBrowser().auth.signInWithPassword({ email, password });
      if (!bad && data.session) { await join(); return; }
    }
    setError(t("badLogin"));
  });
  const leave = () => run(async () => { await supabaseBrowser().auth.signOut({ scope: "local" }); setPhase("new"); });

  const isNew = phase === "new";
  const submit = (e: FormEvent) => { e.preventDefault(); void (isNew ? register() : signIn()); };

  return (
    <main className={s.page}>
      <div className={`${c.card} ${c.form} ${s.box}`}>
        <h1>{t("joinTitle")}</h1>
        {phase === "checking" && <p>{t("checking")}</p>}
        {phase === "invalid" && <p role="alert" className={c.error}>{t("e_listenerInviteInvalid")}</p>}
        {phase === "done" && <><p className={c.note}>{t("done")}</p><Link className={c.btnPrimary} href="/login">{t("goLogin")}</Link></>}
        {phase === "signed" && (
          <>
            <p>{t("joinIntro")}</p>
            <p><b>{fill(t("signedAs"), { name: signedAs })}</b></p>
            {error && <p role="alert" className={c.error}>{error}</p>}
            <button type="button" className={c.btnPrimary} disabled={busy} onClick={() => void run(join)}>{t("joinMine")}</button>
            <button type="button" className={c.btn} disabled={busy} onClick={() => void leave()}>{t("otherPerson")}</button>
          </>
        )}
        {(isNew || phase === "account") && (
          <form className={c.form} onSubmit={submit}>
            <p>{t("joinIntro")}</p>
            {error && <p role="alert" className={c.error}>{error}</p>}
            {isNew && <label className={c.field}>{t("name")}<input required maxLength={100} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></label>}
            <label className={c.field}>{t("phone")}<input required type="tel" inputMode="tel" autoComplete="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)))} /></label>
            <label className={c.field}>{t(isNew ? "password" : "myPassword")}
              <PasswordInput required minLength={isNew ? 8 : undefined} autoComplete={isNew ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} showLabel={t("pwShow")} hideLabel={t("pwHide")} />
            </label>
            {!isNew && <p className={c.sub}>{t("noPassword")}</p>}
            <button type="submit" className={c.btnPrimary} disabled={busy}>{t(isNew ? "register" : "signInJoin")}</button>
            <button type="button" className={c.btn} disabled={busy} onClick={() => { setError(null); setPassword(""); setPhase(isNew ? "account" : "new"); }}>{t(isNew ? "haveAccount" : "newAccount")}</button>
          </form>
        )}
      </div>
    </main>
  );
}
