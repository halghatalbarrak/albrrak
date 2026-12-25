"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { useT } from "@/i18n/useT";
import type { MushafProps } from "./Mushaf";
import s from "./mushaf-button.module.css";

const Mushaf = dynamic(() => import("./Mushaf").then((m) => m.Mushaf), { ssr: false });

/** زرّ «المصحف»: يفتح المصحف فوق الشاشة نفسها، وإغلاقه يعيد إليها كما كانت. */
export function MushafButton({ label, className, onOpen, onClosed, ...props }: Omit<MushafProps, "onClose"> & { label?: string; className?: string; onOpen?: () => void; onClosed?: () => void }) {
  const t = useT("mushaf");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className ?? s.btn} data-testid="open-mushaf" onClick={() => { onOpen?.(); setOpen(true); }}>{label ?? t("title")}</button>
      {open && <Mushaf {...props} onClose={() => { setOpen(false); onClosed?.(); }} />}
    </>
  );
}
