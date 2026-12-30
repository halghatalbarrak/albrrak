"use client";

import { useState } from "react";
import Link from "next/link";
import { Modal } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { guardianMessage, whatsappLink, type GuardianMessageFor } from "@/lib/guardian-message";
import { fill } from "@/lib/ui-format";
import type { GuardianToCall } from "@/lib/call-link";
import { CallGuardian } from "./CallGuardian";
import s from "./guardian-message.module.css";

interface Props extends GuardianMessageFor {
  studentId: string;
  /** رقمٌ صالحٌ لواتساب، أو null. */
  phone: string | null;
  hasGuardian: boolean;
  call: readonly GuardianToCall[];
}

/** «راسل وليّه»: رسالةٌ جاهزة تُعدَّل ثم تُفتح في واتساب. لا تُرسل وحدها. وبلا رقمٍ يُقال ذلك مكان الزرّ. */
export function GuardianMessage({ studentId, phone, hasGuardian, call, ...about }: Props) {
  const t = useT("guardianMessage");
  const [text, setText] = useState<string | null>(null);

  if (!phone) return (
    <span className={s.missing}>
      <b>{t(hasGuardian ? "noPhone" : "noGuardian")}</b>
      <Link href={`/admin/students?student=${studentId}`}>{t(hasGuardian ? "addPhone" : "link")}</Link>
    </span>
  );
  const close = () => setText(null);
  return (
    <span className={s.pair}>
      <button type="button" className={`${c.btn} ${s.tap}`} onClick={() => setText(guardianMessage(about))}>{t(about.female ? "buttonF" : "button")}</button>
      <CallGuardian guardians={call} />
      <Modal open={text !== null} onClose={close} title={fill(t("title"), { name: about.name })} footer={(
        <>
          <a className={`${c.btnPrimary} ${s.tap}`} aria-disabled={!text?.trim()} href={text?.trim() ? whatsappLink(phone, text.trim()) : undefined} target="_blank" rel="noreferrer" onClick={close}>{t("open")}</a>
          <button type="button" className={`${c.btn} ${s.tap}`} onClick={close}>{t("cancel")}</button>
        </>
      )}>
        <label className={c.field}>{t("label")}
          <textarea dir="rtl" lang="ar" rows={7} className={s.text} value={text ?? ""} onChange={(e) => setText(e.target.value)} />
        </label>
        <p className={c.sub}>{t("note")}</p>
      </Modal>
    </span>
  );
}
