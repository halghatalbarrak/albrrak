"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { modesFor, pathMode, savedMode, saveMode, type AdminMode, type ModeUser } from "./admin-mode";

/** وضع الصفحة الحاليّة: وضعُها إن كانت لجانبٍ، وإلّا آخر اختيار. زيارة صفحة جانبٍ تجعله الاختيار. */
export function useAdminMode(user: ModeUser): { mode: AdminMode | null; modes: AdminMode[] } {
  const own = pathMode(usePathname() ?? "");
  const modes = modesFor(user);
  const both = modes.length > 1;
  const [saved, setSaved] = useState<AdminMode | null>(null);
  useEffect(() => { setSaved(savedMode()); }, []);
  useEffect(() => { if (both && own) saveMode(own); }, [both, own]);
  return { mode: both ? own ?? saved ?? modes[0] : modes[0] ?? null, modes };
}

/** صفحةٌ لها نظيرٌ في الجانبين: جانبها من مسارها، وما يُلحق بطلباتها (`q` وحده، أو `and` بعد غيره). */
export function useSide(): { side: AdminMode; base: string; q: string; and: string } {
  const side = pathMode(usePathname() ?? "") ?? "circles";
  return side === "muddakir" ? { side, base: "/admin/muddakir", q: "?mode=muddakir", and: "&mode=muddakir" } : { side, base: "/admin", q: "", and: "" };
}
