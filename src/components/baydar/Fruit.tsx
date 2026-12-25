import type { ReactNode } from "react";

import { fruitKind, type FruitKind } from "@/lib/fruit-icon";
import s from "./baydar.module.css";

const DRAW: Record<FruitKind, ReactNode> = {
  gift: <><path d="M4 11h16v9H4z" /><path d="M3 7h18v4H3zM12 7v13" /><path d="M12 7C9 7 7 6 7 4.5S9.5 2.5 12 7c2.5-4.5 5-4 5-2.5S15 7 12 7z" /></>,
  book: <path d="M12 6.5C10 5 7 4.5 3.5 5v13.5c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5zm0 0V20" />,
  pencil: <><path d="M4 20l1-4.5L16.5 4 20 7.5 8.5 19 4 20z" /><path d="M14 6.5L17.5 10" /></>,
  ball: <><circle cx="12" cy="12" r="9" /><path d="M12 8l3.800 2.800-1.5 4.400H9.700l-1.5-4.400L12 8zM12 3v5M15.800 10.800l4.700-1.7M14.300 15.200l2.900 4.200M9.700 15.200l-2.900 4.200M8.200 10.800L3.5 9.100" /></>,
  bike: <><circle cx="6" cy="16" r="4" /><circle cx="18" cy="16" r="4" /><path d="M6 16l4-7h5l3 7M10 9l3 7H6M9 6.5h2.5M15 9l-.7-3H17" /></>,
  game: <path d="M4 8h4.5a2 2 0 1 1 4 0H17v4.5a2 2 0 1 1 0 4V21H4v-4.5a2 2 0 1 0 0-4V8z" />,
  device: <><path d="M4 15v-2a8 8 0 0 1 16 0v2" /><path d="M4 14h3v6H5a1 1 0 0 1-1-1v-5zM20 14h-3v6h2a1 1 0 0 0 1-1v-5z" /></>,
  watch: <><circle cx="12" cy="12" r="5.5" /><path d="M12 9.5V12l1.7 1.2M9 7l.6-4h4.8L15 7M9 17l.6 4h4.8l.6-4" /></>,
  shirt: <path d="M9 4L4 6.5 3 11l3 .8V20h12v-8.200l3-.8-1-4.5L15 4a3 3 0 0 1-6 0z" />,
  cup: <><path d="M6 8h12l-1.5 12h-9L6 8zM5 8h14M12 8l1.5-5H16" /></>,
  card: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10.5h18M6.5 15h4" /></>,
  tent: <path d="M12 5L3 20h18L12 5zm0 0V3M12 12l-3.5 8M12 12l3.5 8" />,
  medal: <><circle cx="12" cy="15" r="5" /><path d="M8.5 11.5L5 3h5l2 5 2-5h5l-3.5 8.5M12 13v4" /></>,
};

export interface FruitLook { nameAr: string; imageUrl: string | null; imageUrls?: string[]; category?: string | null }

/** صورة الثمرة: المرفوعة أوّلاً (imageUrls)، ثمّ الرابط (imageUrl). القاعدة الواحدة لكلّ موضع. */
export const fruitPhoto = (item: Pick<FruitLook, "imageUrl" | "imageUrls">): string | null => item.imageUrls?.[0] || item.imageUrl || null;

/** صورة الثمرة كاملةً بلا قصّ، وإلّا أيقونةٌ من تصنيفها. */
export function FruitPicture({ item, small }: { item: FruitLook; small?: boolean }) {
  const url = fruitPhoto(item);
  const kind = fruitKind(item.category, item.nameAr);
  return (
    <span className={small ? s.thumb : s.picture} data-kind={url ? "photo" : kind} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url ? <img src={url} alt="" loading="lazy" /> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">{DRAW[kind]}</svg>}
    </span>
  );
}
