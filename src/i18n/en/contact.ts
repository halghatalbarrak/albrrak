// رقم التواصل على صور النشر.
import type { contactAr } from "../ar/contact";

export const contactEn: Record<keyof typeof contactAr, string> = {
  title: "Contact number",
  hint: "Shown on the Harvest Program images you publish. Leave it empty to hide its box.",
  phone: "Mobile",
  save: "Save",
  saved: "Number saved.",
  failed: "Could not save. Please try again.",
  loadFailed: "Could not load.",
  retry: "Try again",
};
