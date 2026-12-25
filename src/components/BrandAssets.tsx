"use client";

import { createContext, useContext, type ReactNode } from "react";
import { getBrandAsset, type BrandAssetKey, type BrandImage, type BrandOverrides } from "@/lib/brand-assets";

const Overrides = createContext<BrandOverrides>({});

/** يحمل ما استبدلته الإدارة إلى المكوّنات كلّها، من تخطيط الموقع. */
export const BrandAssetsProvider = ({ overrides, children }: { overrides: BrandOverrides; children: ReactNode }) => <Overrides.Provider value={overrides}>{children}</Overrides.Provider>;

/** مسار صورة أيّ مفتاح، لمن يعرض عدّة صور. */
export function useBrandSrc(): (key: BrandAssetKey) => string {
  const overrides = useContext(Overrides);
  return (key) => getBrandAsset(key, overrides).src;
}

export const useBrandAsset = (key: BrandAssetKey): BrandImage => getBrandAsset(key, useContext(Overrides));
