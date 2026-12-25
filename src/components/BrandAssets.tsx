"use client";

import { createContext, useContext, type ReactNode } from "react";
import { getBrandAsset, type BrandAssetKey, type BrandImage, type BrandOverrides } from "@/lib/brand-assets";

const Overrides = createContext<BrandOverrides>({});

/** يحمل ما استبدلته الإدارة إلى المكوّنات كلّها، من تخطيط الموقع. */
export const BrandAssetsProvider = ({ overrides, children }: { overrides: BrandOverrides; children: ReactNode }) => <Overrides.Provider value={overrides}>{children}</Overrides.Provider>;

export const useBrandAsset = (key: BrandAssetKey): BrandImage => getBrandAsset(key, useContext(Overrides));
