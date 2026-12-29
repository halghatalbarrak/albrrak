import type { MuddakirStaffRole, Role } from "@prisma/client";

/**
 * الأدوار القابلة للإسناد للكادر من الشاشة. العريف من صفحته، والمستفيدون (وليّ الأمر والطالب) في قسمهم.
 * SELLER صلاحيّةٌ مستقلّة لأيّ حساب كادر، وDONOR يرى مؤشّراتٍ مجمّعة فقط.
 */
export const STAFF_ROLES = ["TECH_ADMIN", "SUPER_ADMIN", "CIRCLE_MANAGER", "REGISTRAR", "TEACHER", "RECITER", "SELLER", "DONOR"] as const satisfies readonly Role[];
const STAFF = new Set<string>(STAFF_ROLES);
export const MUDDAKIR_STAFF = ["SUPERVISOR", "EXAMINER", "ADMIN", "MANAGER"] as const satisfies readonly MuddakirStaffRole[];

export const isStaffRole = (r: string): boolean => STAFF.has(r);

/** كلّ دورٍ وظيفةٌ إلا صفتي المستفيد، والعريف منها. */
export const isJob = (r: string): boolean => r !== "GUARDIAN" && r !== "STUDENT";

/** مرآةٌ لحصر الوظائف في الخادم (muddakir-staff.ts)، والاستثناء الوحيد: معلّم مع مدير البرنامج. */
export function conflicts(roles: readonly string[], staff: readonly string[]): boolean {
  const jobs = roles.filter(isJob);
  if (staff.length === 0 || (staff.length === 1 && jobs.length === 0)) return false;
  return !(staff.length === 1 && staff[0] === "MANAGER" && jobs.length === 1 && jobs[0] === "TEACHER");
}

/** من يعيّن في مُدَّكِر (والخادم يحكم): مدير البرنامج لا يعيّنه إلّا مدير المنصّة. */
export function muddakirCaps(roles: readonly string[], staff: readonly string[]) {
  const platform = roles.includes("SUPER_ADMIN") || roles.includes("CIRCLE_MANAGER");
  const manage = platform || staff.includes("MANAGER");
  return { canEdit: manage || staff.includes("ADMIN"), canEnd: manage, can: (r: string) => (r === "MANAGER" ? platform : manage || staff.includes("ADMIN")) };
}
