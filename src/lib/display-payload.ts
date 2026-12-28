// ما يصل صفحةَ العرض من الخادم (public.ts وhome.ts) — أنواعٌ يشترك فيها العرضُ والاستعراض.
import type { Show } from "./display-auto";
import type { PrayerDay } from "./display-board";
import type { FrameAd, FrameImage } from "./display-seasons";

export interface BadgeMark { nameAr: string; emoji: string | null; /** نوع شرطه، ومنه صورته */ kind?: string }
export interface RankItem { rank: number; name: string; /** حلقته، وتغيب عن حافظٍ بلا حلقة */ circle?: string | null; points: number; badges: BadgeMark[] }
export interface HomeTop { rank: number; name: string; points: number; isSon: boolean }
export interface HomeSon {
  name: string; /** حلقته أو برنامجه */ place: string | null; points: number; rank: number | null; streak: number; motivation: string | null; badges: BadgeMark[];
  /** أقرب وسامٍ لم يكسبه، وشرطه */ nextBadge?: (BadgeMark & { descAr: string }) | null;
  top: HomeTop[]; /** صفّه حين يكون خارج الأوائل */ own: HomeTop | null;
}
export interface CircleRow { rank: number; name: string; average: number; students: number }
export type Slide =
  | { type: "program"; programNameAr: string; durationSec: number; ranking: RankItem[] }
  | { type: "circles"; titleAr: string; durationSec: number; circles: CircleRow[] }
  | { type: "home"; durationSec: number; sons: HomeSon[] }
  | { type: "image"; imageUrl: string; durationSec: number };
export interface Plan { images: FrameImage[]; ads: FrameAd[]; perView: number; durationSec: number }
export interface TvSegment { startMs: number; endMs: number; show: Show | null; plan: Plan | null }

interface Common { nameAr: string; refreshSec: number; background: { url: string; type: "IMAGE" | "VIDEO" } | null; serverNowMs: number; build: string; slides: Slide[] }
export type Payload = Common & (
  | { kind: "MOSQUE"; hijriAdjust: number; /** تغيب في استعراض خانة صورٍ وحدها: بلا لوحة المواقيت */ prayers?: PrayerDay[]; segments: TvSegment[]; shows: Partial<Record<Show, Slide[]>> }
  | { kind: "HOME" }
);
