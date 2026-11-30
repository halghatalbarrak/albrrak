// وجهة الدخول بحسب دور المستخدم — مُستخدَمة في تسجيل الدخول وفي صفحة «/».
// الأولوية: SUPER_ADMIN > CIRCLE_MANAGER > TEACHER > GUARDIAN > MUDDAKIR_HAFIZ > وظيفة مدّكر > STUDENT > DONOR > افتراضيّ.

import { muddakirLanding } from "./muddakir-landing";

export type HomeContext = {
  roles: readonly string[];
  muddakirStaff?: readonly string[];
};

/** المسارات المتاحة لكل دور — بالترتيب الأولويّ. */
const ROLE_PATHS: { role: string; path: string }[] = [
  { role: "SUPER_ADMIN",      path: "/admin/report" },
  { role: "CIRCLE_MANAGER",   path: "/admin/report" },
  { role: "TEACHER",          path: "/admin/unified" },
  { role: "GUARDIAN",         path: "/guardian" },
  { role: "MUDDAKIR_HAFIZ",   path: "/muddakir" },
  { role: "STUDENT",          path: "/me" },
  { role: "DONOR",            path: "/admin/donor" },
];

/** الصفحة الرئيسية للمستخدم بحسب دوره الأعلى أولويّةً. */
export function homeFor({ roles, muddakirStaff = [] }: HomeContext): string {
  for (const { role, path } of ROLE_PATHS) {
    if (roles.includes(role)) return path;
  }
  // لا دورَ عامّ — ابحث في وظائف المدّكر.
  const landing = muddakirLanding(roles, muddakirStaff);
  if (landing) return landing;
  return "/me";
}

/**
 * قائمة الأدوار القابلة للتبديل — ترتيب العرض في مبدّل الأدوار.
 * كلّ دور يحمل اسمه والمسار المقابل له.
 */
export function switchableRoles({ roles, muddakirStaff = [] }: HomeContext): { label: string; path: string }[] {
  const result: { label: string; path: string }[] = [];
  const LABELS: Record<string, string> = {
    SUPER_ADMIN:    "الإدارة",
    CIRCLE_MANAGER: "المشرف",
    TEACHER:        "المعلّم",
    GUARDIAN:       "ولي الأمر",
    MUDDAKIR_HAFIZ: "الحافظ",
    STUDENT:        "الطالب",
    DONOR:          "المانح",
  };
  for (const { role, path } of ROLE_PATHS) {
    if (roles.includes(role)) result.push({ label: LABELS[role] ?? role, path });
  }
  const landing = roles.length === 0 ? muddakirLanding(roles, muddakirStaff) : null;
  if (landing) result.push({ label: "مدّكر", path: landing });
  return result;
}
