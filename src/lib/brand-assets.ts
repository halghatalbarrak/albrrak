// صور المنصّة — المصدر الوحيد لمساراتها ومقاساتها. لا يُكتب مسار صورةٍ في أيّ مكوّن:
//   الخادم:  getBrandAsset(key, await brandOverrides())      (src/server/brand-assets.ts)
//   المكوّن: useBrandAsset(key)                               (src/components/BrandAssets.tsx)
// والاسم والمكان المعروضان للإدارة في نصوص brandImages (name_/place_)، ونصّ الأوسمة البديل اسمُ الوسام نفسه.

import type { BadgeConditionKind } from "@prisma/client";

export type AssetShape = "door" | "map" | "square";
interface Asset { file: string; width: number; height: number; shape: AssetShape }

const door = (n: number): Asset => ({ file: `sections/s3d-${n}.webp`, width: 960, height: 540, shape: "door" });
const square = (file: string): Asset => ({ file, width: 256, height: 256, shape: "square" });

export const BRAND_ASSETS = {
  "section.unified": door(0),
  "section.circles": door(1),
  "section.students": door(2),
  "section.reports": door(3),
  "section.harvest": door(4),
  "section.curricula": door(5),
  "section.points": door(6),
  "section.market": door(7),
  "section.events": door(8),
  "section.muddakir": door(9),
  "section.family": door(10),
  "section.settings": door(11),
  "journey.map": { file: "journey/jmap.webp", width: 900, height: 1600, shape: "map" },
  "journey.pin": square("journey/pin.webp"),
  "badge.streak": square("journey/bd-1.webp"),
  "badge.stage": square("journey/bd-2.webp"),
  "badge.treasure": square("journey/bd-3.webp"),
  "badge.noMistake": square("journey/bd-4.webp"),
  "badge.khatm": square("journey/bd-5.webp"),
  "badge.firstDay": square("journey/bd-6.webp"),
  "display.lantern": square("display/lan.webp"),
} as const satisfies Record<string, Asset>;

/** زخارف ثابتة لا تُستبدل من الإدارة. (و`pattern-tile` في globals.css.) */
export const DECOR = {
  sidebarMosque: "/brand/sidebar-mosque.webp",
  homeRehal: "/brand/hero-rehal.webp",
  divider: "/brand/divider.webp",
  homeScreen: "/brand/display-home-bg.webp",
  divider: "/brand/divider.webp",
} as const;

export type BrandAssetKey = keyof typeof BRAND_ASSETS;
export const BRAND_ASSET_KEYS = Object.keys(BRAND_ASSETS) as BrandAssetKey[];
export const isBrandAssetKey = (x: unknown): x is BrandAssetKey => typeof x === "string" && Object.hasOwn(BRAND_ASSETS, x);

export interface BrandImage { src: string; width: number; height: number }
/** ما استبدلته الإدارة. */
export type BrandOverrides = Partial<Record<BrandAssetKey, BrandImage>>;

/** صورة المفتاح: ما رفعته الإدارة إن وُجد، وإلّا الأصليّة. */
export function getBrandAsset(key: BrandAssetKey, overrides: BrandOverrides = {}): BrandImage {
  const { file, width, height } = BRAND_ASSETS[key];
  return overrides[key] ?? { src: `/brand/${file}`, width, height };
}

/** صورة كلّ وسامٍ من أوسمة GAMIFICATION_RULES §٥ بنوع شرطه. الأوسمة أكثر من الصور، فتشترك المتقاربة. */
const BADGE_ASSET: Record<BadgeConditionKind, BrandAssetKey> = {
  STREAK_DAYS: "badge.streak", FIRST_WEEK_COMPLETE: "badge.streak",
  FIRST_DAY: "badge.firstDay",
  STAGE_COMPLETE: "badge.stage", TRACK_OR_DEGREE_COMPLETE: "badge.stage",
  HIFZ_KHATM: "badge.khatm", TATHBIT_CERTIFICATE: "badge.khatm",
  WEEK_NO_ERROR: "badge.noMistake", STAGE_RECITATION_NO_ERROR: "badge.noMistake", FACES_HEARD_NO_ERROR: "badge.noMistake",
};
/** null لنوعٍ مجهول (بياناتٌ مخزَّنة من قبل)، فيبقى الوسام برمزه. */
export const badgeAsset = (kind: string | undefined): BrandAssetKey | null => (kind && Object.hasOwn(BADGE_ASSET, kind) ? BADGE_ASSET[kind as BadgeConditionKind] : null);

const RATIO: Record<AssetShape, number> = { door: 16 / 9, map: 9 / 16, square: 1 };
/** أتناسب أبعادُ الصورة مكانها؟ بسماحية 2%. */
export const fitsAsset = (key: BrandAssetKey, width: number, height: number): boolean =>
  Math.abs(width / height / RATIO[BRAND_ASSETS[key].shape] - 1) <= 0.02;
