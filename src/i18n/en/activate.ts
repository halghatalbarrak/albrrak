import type { activateAr } from "@/i18n/ar/activate";

export const activateEn: Record<keyof typeof activateAr, string> = {
  titleReset: "Reset password",
  titleActivate: "Activate account",
  checking: "Checking…",
  noToken: "The link has no code.",
  invalidLink: "Invalid link.",
  doneMsg: "Your password is set. You can sign in now.",
  goLogin: "Go to sign in",
  readyHint: "Choose a new password (eight characters or more).",
  fieldPassword: "Password",
  fieldPasswordConfirm: "Confirm password",
  saveAndLogin: "Save and sign in",
  pwShow: "Show password",
  pwHide: "Hide password",
  errPasswordShort: "The password needs eight characters or more.",
  errPasswordMismatch: "The two passwords do not match.",
  errSave: "Could not set the password.",
};
