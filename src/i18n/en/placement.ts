import type { PlacementKey } from "../ar/placement";

export const placementEn: Record<PlacementKey, string> = {
  title: "Place students",
  intro: "Students who are ready and only need a circle. Students still waiting for acceptance, the reading test or the manager's approval are not shown, and no one is moved out of a circle here.",
  waiting: "Waiting for a circle ({n})",
  noneWaiting: "No one is waiting for a circle.",
  position: "In a circle, position not set ({n})",
  setPosition: "Set position",
  years: "{n} years old",
  circle: "Circle",
  pick: "Choose a circle",
  place: "Place in {x}",
  placeShort: "Place",
  placed: "{x} was placed in {c}.",
  recent: "Recently placed",
  by: "Placed by {x} · {d}",
  MARAQI: "Maraqi",
  QAIDAH_MADANIYYAH: "Madinah Reading Primer",
  MUDDAKIR: "Al-Muddakir",
  failed: "Not done. Try again.",
  loadFailed: "Could not load, or you are not allowed to place students.",
  retry: "Try again",
};
