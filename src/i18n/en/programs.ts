import type { programsAr } from "@/i18n/ar/programs";

export const programsEn: Record<keyof typeof programsAr, string> = {
  crumbHome: "Home",
  crumbAdmin: "Administration",
  crumbProgramSettings: "Program settings",
  errForbidden: "No access. Program settings are for the supervisor or director.",
  errLoadSettings: "Could not load the settings.",
  errSave: "Could not save.",
  okSaved: "Settings saved.",
  titlePrefix: "Settings: ",
  loading: "Loading…",
  intro: "When a student graduates from this program, they move automatically (the next day) to the next program on the default track. Without a setting there is no move, and the supervisor is alerted.",
  fieldNextProgram: "Next program (after graduation)",
  optionNoTransition: "— No move —",
  fieldDefaultTrack: "Default track for those who move (they start it from Al-Fatihah)",
  saveNextFirst: "Save the next program first, then choose its track.",
  optionNoTrack: "— No track —",
  saveBtn: "Save settings",
};
