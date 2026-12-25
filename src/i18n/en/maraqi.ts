import type { maraqiAr } from "@/i18n/ar/maraqi";

export const maraqiEn: Record<keyof typeof maraqiAr, string> = {
  trackCompletedTeacher: "Track completed. Move the student to the next track",
  trackCompletedStudent: "You completed your track. May Allah bless you 🎉",
  noTrackYet: "The track is not set yet (pace test)",
  onLeaveNoTarget: "On leave before the stage exam: no target today.",
  noTargetToday: "No target today.",
  memorize: "Memorize",
  repeatYesterdayPrefix: "Repeat yesterday’s passage (not mastered): ",
  consolidate: "Consolidate",
  noConsolidationYet: "Nothing to consolidate yet",
  lastUnitsPrefix: "Last ",
  review: "Review",
  noReviewTodayHoliday: "No review today (day off)",
  noConsolidatedForReview: "Nothing consolidated to review yet",
  todaySharePrefix: "Today’s share (weakest first): ",
};
