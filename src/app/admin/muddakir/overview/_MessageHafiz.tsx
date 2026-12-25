"use client";

import { useState } from "react";
import { hafizFollowMessage } from "@/i18n/ar/outgoing";
import { Modal } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import g from "@/components/guardian-message.module.css";
import { useT } from "@/i18n/useT";
import { whatsappLink } from "@/lib/guardian-message";
import { fill } from "@/lib/ui-format";

/** «راسله»: رسالةٌ إلى الحافظ نفسه تُعدَّل ثمّ تُفتح في واتساب. لا يُرسل شيءٌ من المنصّة. */
export function MessageHafiz({ name, phone }: { name: string; phone: string | null }) {
  const t = useT("muddakirOverview");
  const [text, setText] = useState<string | null>(null);
  if (!phone) return <span className={c.sub}>{t("noPhone")}</span>;
  const close = () => setText(null);
  return (
    <>
      <button type="button" className={`${c.btn} ${g.tap}`} onClick={() => setText(fill(hafizFollowMessage, { name }))}>{t("contact")}</button>
      <Modal open={text !== null} sheet onClose={close} title={fill(t("msgTitle"), { name })} footer={(
        <>
          <a className={`${c.btnPrimary} ${g.tap}`} aria-disabled={!text?.trim()} href={text?.trim() ? whatsappLink(phone, text.trim()) : undefined} target="_blank" rel="noreferrer" onClick={close}>{t("msgOpen")}</a>
          <button type="button" className={`${c.btn} ${g.tap}`} onClick={close}>{t("cancel")}</button>
        </>
      )}>
        <label className={c.field}>{t("msgLabel")}
          <textarea dir="rtl" lang="ar" rows={5} className={g.text} value={text ?? ""} onChange={(e) => setText(e.target.value)} />
        </label>
        <p className={c.sub}>{t("msgNote")}</p>
      </Modal>
    </>
  );
}
