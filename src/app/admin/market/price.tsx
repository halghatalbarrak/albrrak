"use client";

import { useEffect, useState } from "react";

import m from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { pointsFor, riyalOf, type MarketPricing } from "@/lib/market-price";
import { fill, num } from "@/lib/ui-format";

/** «السعر بالريال» ونقاطه: تظهر النقاط فور كتابة السعر، وللإدارة أن تكتب غيرها. */
export function usePrice(initial: { riyal: number | null; points: number | null }, pricing: MarketPricing | null) {
  const t = useT("market"), locale = useLocale();
  const [riyal, setRiyal] = useState(initial.riyal === null ? "" : String(initial.riyal));
  const [points, setPoints] = useState(initial.points ? String(initial.points) : "");
  const value = riyalOf(riyal);
  const auto = pricing && value !== null && value > 0 ? pointsFor(value, pricing) : null;
  const [fresh, setFresh] = useState(false); // سعرٌ كُتب ولم تُكتب نقاطه بعد، ولو سبق وصول الإعدادات
  useEffect(() => { if (fresh && auto !== null) { setPoints(String(auto)); setFresh(false); } }, [fresh, auto]);
  return {
    body: { priceRiyal: value, pricePoints: Number(points) },
    ready: points.trim() !== "",
    fields: <>
      <label className={m.field}>{t("riyal")}<input type="number" min="0" step="0.01" inputMode="decimal" data-testid="riyal" value={riyal} onChange={(e) => { setRiyal(e.target.value); setFresh(true); }} /></label>
      <label className={m.field}>{t("points")}<input type="number" min="1" inputMode="numeric" data-testid="points" value={points} onChange={(e) => { setPoints(e.target.value); setFresh(false); }} /></label>
    </>,
    hint: auto !== null && pricing && <p className={m.note} data-testid="price-hint">{fill(t(auto === pricing.cap ? "priceCapped" : "priceHint"), { riyal: num(value!, locale), add: num(pricing.add, locale), cap: num(pricing.cap, locale), points: num(auto, locale) })}</p>,
  };
}
