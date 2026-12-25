"use client";

import Image from "next/image";
import type { CSSProperties } from "react";
import { useBrandAsset } from "@/components/BrandAssets";
import type { BadgeMark } from "@/lib/display-payload";
import { badgeAsset, type BrandAssetKey } from "@/lib/brand-assets";

interface Props {
  badge: BadgeMark;
  /** رقمٌ بالبكسل، أو طولٌ بوحدة شاشة التلفاز. */ size: number | string;
  /** غير مكتسب ⟵ رماديّ. */ dim?: boolean;
  /** الاسم مكتوبٌ بجانبه بلغة القارئ. */ alt?: string;
}
const DIM: CSSProperties = { filter: "grayscale(1) opacity(.45)" };

/** صورة الوسام، وما لا صورة له يبقى برمزه. */
export function BadgeIcon({ badge, size, dim, alt }: Props) {
  const key = badgeAsset(badge.kind), name = alt ?? badge.nameAr;
  const box: CSSProperties = { width: size, height: size, flex: "none", ...(dim ? DIM : {}) };
  if (key) return <Picture asset={key} alt={name} style={box} px={typeof size === "number" ? size : 96} />;
  return <span role="img" aria-label={name} data-testid="badge-icon" style={{ ...box, display: "inline-flex", alignItems: "center", justifyContent: "center", lineHeight: 1, fontSize: `calc(${typeof size === "number" ? `${size}px` : size} * .72)` }}>{badge.emoji ?? "🏅"}</span>;
}

function Picture({ asset, alt, style, px }: { asset: BrandAssetKey; alt: string; style: CSSProperties; px: number }) {
  const { src, width, height } = useBrandAsset(asset);
  return <Image src={src} width={width} height={height} sizes={`${px}px`} alt={alt} data-testid="badge-icon" style={{ ...style, objectFit: "contain", verticalAlign: "middle" }} />;
}
