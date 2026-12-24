// صفحة كلّ دورٍ في المنصّة — مصدرٌ واحد لما يُفتح بعد الدخول، وللصفحة «/»، ولروابط التنقّل بين الأدوار.
// دوالّ نقيّة: يكفيها ردّ /api/me (وعدد حلقات المعلّم إن عُرف).
//
// الأولويّة (الأعلى أوّلاً):
//   الإدارة > معلّمٌ له حلقة > طاقم مُدَّكِر > معلّمٌ بلا حلقة/مُسمِّع > مختبِر > مانح > أمين بيدر > حافظ > وليّ أمر > طالب > مسمّع اليوم القرآنيّ.

export type RoleHomeKey = "admin" | "circle" | "muddakir" | "reciter" | "exam" | "donor" | "seller" | "hafiz" | "guardian" | "student" | "listener";
export interface RoleHome { key: RoleHomeKey; href: string }

export interface HomeForInput {
  roles: readonly string[];
  muddakirStaff?: readonly string[];
  isMuddakirHafiz?: boolean;
  isListener?: boolean;
  /** سجلّ الطالب كما يردّه /api/me: ‏null ⟵ لا سجلّ له، وغير معروفٍ ⟵ يُحكم بالدور. */
  student?: unknown;
  /** هل للمعلّم حلقةٌ نشطة؟ غير معروفٍ ⟵ لا يُقدَّم على طاقم المُدَّكِر. */
  teacherHasCircles?: boolean;
}

/** رئيسيّة الإدارة (§٢): للأدمن والمشرف العام ومدير الحلقات. */
export const ADMIN_HOME = "/admin";
export const isAdminHome = (roles: readonly string[]): boolean =>
  roles.some((r) => r === "TECH_ADMIN" || r === "SUPER_ADMIN" || r === "CIRCLE_MANAGER");

/** رئيسيّة المُدَّكِر: لمن يدير البرنامج (مديره وإداريّه، وإدارة المنصّة). */
export const MUDDAKIR_HOME = "/admin/muddakir/overview";
export const runsProgram = (staff: readonly string[]): boolean => staff.includes("MANAGER") || staff.includes("ADMIN");

/** أله «صفحتي»؟ — لصاحب سجلّ الطالب وحده، ولو حمل الدور بلا سجلّ. */
export const hasStudentPage = (me: Pick<HomeForInput, "roles" | "student">): boolean =>
  me.student === undefined ? me.roles.includes("STUDENT") : me.student !== null;

/** صفحات أدوار المستخدم كلّها، الأعلى أوّلاً. */
export function roleHomes(me: HomeForInput): RoleHome[] {
  const has = (r: string) => me.roles.includes(r);
  const staff = me.muddakirStaff ?? [];
  const teacher = has("TEACHER");
  const runsMuddakir = staff.some((r) => r === "MANAGER" || r === "ADMIN" || r === "SUPERVISOR") || has("ARIF");
  const circle: RoleHome = { key: "circle", href: "/admin/unified" };
  const circleFirst = teacher && !!me.teacherHasCircles;

  const homes: RoleHome[] = [];
  if (isAdminHome(me.roles)) homes.push({ key: "admin", href: ADMIN_HOME });
  if (circleFirst) homes.push(circle);
  if (runsMuddakir) homes.push({ key: "muddakir", href: runsProgram(staff) ? MUDDAKIR_HOME : "/admin/muddakir" });
  if (teacher && !circleFirst) homes.push(circle);
  if (has("RECITER")) homes.push({ key: "reciter", href: "/admin/hasad" });
  if (staff.includes("EXAMINER")) homes.push({ key: "exam", href: "/muddakir/recitation" });
  if (has("DONOR")) homes.push({ key: "donor", href: "/admin/donor" });
  if (has("SELLER")) homes.push({ key: "seller", href: "/sell" });
  // الحافظ صفحته يومُه، و«صفحتي» في قائمته: لا يُعدّان دورين.
  if (me.isMuddakirHafiz) homes.push({ key: "hafiz", href: "/muddakir" });
  if (has("GUARDIAN")) homes.push({ key: "guardian", href: "/guardian" });
  if (!me.isMuddakirHafiz && hasStudentPage(me)) homes.push({ key: "student", href: "/me" });
  if (me.isListener) homes.push({ key: "listener", href: "/listener" });
  return homes;
}

/** أوّل صفحةٍ لصاحب الحساب، أو null لمن لا صفحة لدوره (يبقى على «/»). */
export const homeFor = (me: HomeForInput): string | null => roleHomes(me)[0]?.href ?? null;

/**
 * الوجهة بعد الدخول مباشرةً. المعلّم الذي في طاقم المُدَّكِر يمرّ بـ«/» لأنّ وجهته تتوقّف على حلقاته،
 * وكذلك من لا صفحة لدوره. ولا أحد يُرسَل إلى «صفحتي» احتياطاً.
 */
export function landingAfterLogin(me: HomeForInput): string {
  const homes = roleHomes(me);
  if (homes[0]?.key === "muddakir" && me.roles.includes("TEACHER") && me.teacherHasCircles === undefined) return "/";
  return homes[0]?.href ?? "/";
}
