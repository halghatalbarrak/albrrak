import type { HolidaysKey } from "../ar/holidays";

export const holidaysEn: Record<HolidaysKey, string> = {
  title: "Annual holidays",
  crumbHome: "Home",
  crumbAdmin: "Administration",
  intro: "These days are not counted in the expected khatmah date. Friday and Saturday are always excluded, so do not add them.",
  name: "Holiday name",
  from: "From",
  to: "To",
  add: "Add",
  save: "Save",
  cancel: "Cancel",
  edit: "Edit",
  remove: "Delete",
  confirmRemove: "Confirm delete?",
  empty: "No holidays entered yet.",
  loadFailed: "Could not load the holidays.",
  retry: "Try again",
  failed: "Not done. Try again.",
  noPermission: "This page is for administrators.",
};
