"use client";

import { useState, type ReactNode } from "react";

import s from "@/components/baydar/baydar.module.css";
import { call } from "@/components/baydar/client";
import { Modal } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import type { MarketPricing } from "@/lib/market-price";
import type { AdminSuggestion } from "@/server/gift-suggestions";
import type { PendingGift } from "@/server/market";
import { usePrice } from "./price";

type Props = { pricing: MarketPricing; onClose: () => void; onDone: () => Promise<void> };

/** نافذة القرار: قبولٌ أو رفض، والسبب يراه صاحبه. */
function Decide({ title, url, id, approveBody, canApprove, reasonOnApprove, children, onClose, onDone }: Omit<Props, "pricing"> & {
  title: string; url: string; id: string; approveBody: object; canApprove: boolean; reasonOnApprove: boolean; children: ReactNode;
}) {
  const t = useT("market");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (action: "approve" | "reject") => {
    setBusy(true); setError(null);
    const r = await call(url, { method: "PATCH", body: { id, action, reason, ...(action === "approve" ? approveBody : {}) } });
    setBusy(false);
    if (!r.data) { setError(r.error ?? t("errDoAction")); return; }
    onClose(); await onDone();
  };
  const said = !!reason.trim();
  return (
    <Modal open onClose={onClose} title={title} footer={<>
      <button type="button" className={`${m.btnPrimary} ${s.tap}`} disabled={busy || !canApprove || (reasonOnApprove && !said)} onClick={() => void send("approve")}>{t("accept")}</button>
      <button type="button" className={`${m.btnDanger} ${s.tap}`} disabled={busy || !said} onClick={() => void send("reject")}>{t("refuse")}</button>
    </>}>
      <div className={m.form}>
        {children}
        <label className={m.field}>{t(reasonOnApprove ? "reasonBoth" : "reasonReject")}<textarea value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></label>
        {error && <p role="alert" className={m.error}>{error}</p>}
      </div>
    </Modal>
  );
}

export function DecideGift({ gift, pricing, ...rest }: Props & { gift: PendingGift }) {
  const t = useT("market");
  const price = usePrice({ riyal: gift.priceRiyal, points: gift.suggestedPoints }, pricing);
  return (
    <Decide title={gift.nameAr} url="/api/admin/market/gifts" id={gift.id} approveBody={price.body} canApprove={price.ready} reasonOnApprove={false} {...rest}>
      <p className={s.sub}>{t("giftFor")}: {gift.only ?? t("giftAll")} · {t("giftBy")}: {gift.proposedByName ?? "—"}</p>
      <div className={m.two}>{price.fields}</div>{price.hint}
      <p className={s.sub}>{t("giftOutside")}</p>
    </Decide>
  );
}

export function DecideSuggestion({ suggestion, pricing, ...rest }: Props & { suggestion: AdminSuggestion }) {
  const t = useT("market");
  const price = usePrice({ riyal: null, points: null }, pricing);
  const [stock, setStock] = useState("1");
  const [showTo, setShowTo] = useState("ALL");
  return (
    <Decide title={suggestion.nameAr} url="/api/admin/market/suggestions" id={suggestion.id} approveBody={{ ...price.body, stock: Number(stock), showTo }} canApprove={price.ready && price.body.priceRiyal !== null && !!stock} reasonOnApprove {...rest}>
      <p className={s.sub}>{suggestion.studentName}{suggestion.reason && ` · ${suggestion.reason}`}</p>
      <div className={m.two}>{price.fields}</div>{price.hint}
      <div className={m.two}>
        <label className={m.field}>{t("quantity")}<input type="number" min="1" inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value)} /></label>
        <label className={m.field}>{t("showTo")}<select value={showTo} onChange={(e) => setShowTo(e.target.value)}>
          <option value="ALL">{t("scopeAll")}</option><option value="CIRCLES">{t("scopeCircles")}</option><option value="MUDDAKIR">{t("scopeMuddakir")}</option><option value="STUDENT">{t("onlyHim")}</option>
        </select></label>
      </div>
    </Decide>
  );
}
