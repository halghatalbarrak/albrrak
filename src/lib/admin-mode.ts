// وضعا الإدارة: «الحلقات» و«المُدَّكِر». لا تختلط أرقامهما، ومن صلاحيّته في جانبٍ واحد لا يرى المفتاح.
// دوالّ نقيّة: يكفيها دور المستخدم ومساره. الصلاحيّة نفسها في الخادم؛ هذا عرضٌ وتنقّل.
import { ADMIN_HOME, MUDDAKIR_HOME, isAdminHome, runsProgram } from "./home-for";

export const ADMIN_MODES = ["circles", "muddakir"] as const;
export type AdminMode = (typeof ADMIN_MODES)[number];
export interface ModeUser { roles: readonly string[]; muddakirStaff?: readonly string[]; /** معلّمٌ في حلقته حفّاظ. */ teachesMuddakir?: boolean }

const supervises = (u: ModeUser) => u.roles.includes("SUPER_ADMIN") || u.roles.includes("CIRCLE_MANAGER");

/** الأوضاع التي له فيها عمل. المفتاح يظهر لمن له الاثنان. */
export function modesFor(u: ModeUser): AdminMode[] {
  const circles = supervises(u) || u.roles.includes("TEACHER");
  const muddakir = supervises(u) || u.roles.includes("ARIF") || !!u.teachesMuddakir || (u.muddakirStaff ?? []).some((r) => r !== "EXAMINER");
  return ADMIN_MODES.filter((m) => (m === "circles" ? circles : muddakir));
}

export function modeHome(mode: AdminMode, u: ModeUser): string {
  if (mode === "circles") return isAdminHome(u.roles) ? ADMIN_HOME : "/admin/unified";
  if (supervises(u) || runsProgram(u.muddakirStaff ?? [])) return MUDDAKIR_HOME;
  return modesFor({ ...u, teachesMuddakir: false }).includes("muddakir") ? "/admin/muddakir" : "/admin/muddakir/attendance";
}

const MUDDAKIR_PATHS = ["/admin/muddakir", "/muddakir"];
const CIRCLES_PATHS = [
  "/admin/unified", "/admin/circles", "/admin/attendance", "/admin/attendance-lock", "/admin/arifs", "/admin/substitutes",
  "/admin/applications", "/admin/approvals", "/admin/enrollment", "/admin/placement", "/admin/report", "/admin/analytics", "/admin/hasad",
  "/admin/economy", "/admin/market", "/admin/display", "/programs",
];

/** قائمة الطلاب للحلقات (ونظيرها في المُدَّكِر /admin/muddakir/students)، وصفحة الطالب الواحد مشتركة. */
const CIRCLES_EXACT = ["/admin/students", "/admin/students/new", "/admin/students/import"];

/** وضع الصفحة نفسها، أو null لصفحةٍ مشتركة (التلعيب، الفعاليّات، المستخدمون، الإجازات…) تتبع آخر اختيار. */
export function pathMode(path: string): AdminMode | null {
  const under = (list: string[]) => list.some((p) => path === p || path.startsWith(`${p}/`));
  if (under(MUDDAKIR_PATHS)) return "muddakir";
  if (CIRCLES_EXACT.includes(path)) return "circles";
  return path === ADMIN_HOME || under(CIRCLES_PATHS) ? "circles" : null;
}

const KEY = "albrrak.mode";
export function savedMode(): AdminMode | null {
  try { const v = localStorage.getItem(KEY); return ADMIN_MODES.find((m) => m === v) ?? null; } catch { return null; }
}
export function saveMode(mode: AdminMode): void {
  try { localStorage.setItem(KEY, mode); } catch { /* متصفّحٌ يمنع التخزين: يبقى الوضع لهذه الصفحة */ }
}

/** وجهة من له الوضعان بعد الدخول: آخر اختيارٍ له. null ⟵ لا اختيار محفوظ، أو جانبٌ واحد. */
export function savedModeHome(u: ModeUser): string | null {
  const mode = savedMode();
  return mode && modesFor(u).length > 1 ? modeHome(mode, u) : null;
}
