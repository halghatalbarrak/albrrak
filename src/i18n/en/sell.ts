import type { sellAr } from "@/i18n/ar/sell";

export const sellEn: Record<keyof typeof sellAr, string> = {
  scanHint: "Scan the picker’s code with the camera, or enter the backup number.",
  scanWithCamera: "Scan with the camera",
  stopCamera: "Stop the camera",
  search: "Search",
  student: "Student",
  cancelOtherStudent: "Cancel / another student",
  chooseFruit: "Choose the fruit",
  insufficientBalance: "Not enough points",
  noFruitsNow: "No fruits available now.",
  deliver: "Hand over and deduct {n} points",
  after: "Balance after: {n} points",
};
