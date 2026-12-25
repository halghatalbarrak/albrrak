"use client";

import { toLatinDigits } from "@/lib/digits";
import m from "@/components/ui/manage.module.css";
import s from "./kid.module.css";

/** خانة رمزٍ من أربعة أرقام، ولو كُتبت بالأرقام العربيّة. */
export function CodeInput({ label, value, onChange, autoFocus }: { label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className={m.field}>{label}
      <input className={s.code} type="password" inputMode="numeric" autoComplete="one-time-code" maxLength={4} autoFocus={autoFocus} value={value} onChange={(e) => onChange(toLatinDigits(e.target.value).replace(/\D/g, "").slice(0, 4))} />
    </label>
  );
}
