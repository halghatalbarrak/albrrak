// منطق الصفحة الرئيسية لمستخدمٍ بأكثر من دور — دالّةٌ نقيّةٌ قابلةٌ للاختبار.
// المدخلات وحدها تكفي (لا قاعدة بيانات): الأدوار + وظيفة المدّكر.
//
// الأولوية (تنازليّاً):
//   مدير المنصّة > طاقم مُدّكِر (مدير/إداريّ/مشرف) > TEACHER > GUARDIAN > RECITER > طالب.
// معلّمٌ + مدير مُدّكِر → مركز المدّكر (المدّكر أعلى أولوية من TEACHER).

/** سياق الدور النشط — يُخزَّن في localStorage ويُحدَّد عبر مبدّل الأدوار. */
export type UserContext = "circles" | "muddakir" | "reciter" | "student";

export interface HomeForInput {
  roles: readonly string[];
  muddakirStaff: readonly string[];
  /**
   * هل للمعلّم حلقةٌ نشطة؟ — مقبولٌ للتوافق، لا يؤثّر في الأولوية بعد الآن.
   */
  teacherHasCircles?: boolean;
}

const CIRCLE_ADMIN = ["SUPER_ADMIN", "CIRCLE_MANAGER"] as const;
/** رئيسيّة الإدارة (§٢): للأدمن والمشرف العام ومدير الحلقات. */
export const ADMIN_HOME = "/admin";
export const isAdminHome = (roles: readonly string[]): boolean =>
  roles.some((r) => r === "TECH_ADMIN" || (CIRCLE_ADMIN as readonly string[]).includes(r));
/** طاقم مُدّكِر يُعاد توجيهه إلى مركز المدّكر: مدير + إداريّ + مشرف. */
const MUDDAKIR_REDIRECT = ["MANAGER", "ADMIN", "SUPERVISOR"] as const;

/**
 * الصفحة الرئيسية الموصى بها حسب الدور والتكليف.
 * @returns redirect — مسار التحويل الفوريّ، أو null للوحة الرئيسية الاعتياديّة.
 * @returns context — السياق الافتراضيّ لمبدّل الأدوار.
 */
export function homeFor(input: HomeForInput): { redirect: string | null; context: UserContext } {
  const { roles, muddakirStaff } = input;
  const isTeacher = roles.includes("TEACHER");
  const isMuddakirAny = muddakirStaff.some((r) => (MUDDAKIR_REDIRECT as readonly string[]).includes(r));
  const isGuardian = roles.includes("GUARDIAN");
  const isReciter = roles.includes("RECITER");

  // ١. مدير المنصّة → رئيسيّة الإدارة دائمًا (أعلى أولوية)
  if (isAdminHome(roles)) return { redirect: ADMIN_HOME, context: "circles" };

  // ٢. طاقم مُدّكِر: معلّم + له حلقاتٌ → يبقى على اللوحة + يرى مبدّل الأدوار؛ وإلا → مركز المدّكر.
  if (isMuddakirAny) {
    if (isTeacher && input.teacherHasCircles) return { redirect: null, context: "circles" };
    return { redirect: "/admin/muddakir", context: "muddakir" };
  }

  // ٣. معلّم → لوحة المعلّم
  if (isTeacher) return { redirect: null, context: "circles" };

  // ٤. وليّ أمر → صفحة الولي
  if (isGuardian) return { redirect: "/guardian", context: "student" };

  // ٥. مُسمِّع → لوحة المُسمِّع
  if (isReciter) return { redirect: null, context: "reciter" };

  // ٦. طالب/مجهول → طالب
  return { redirect: null, context: "student" };
}

/**
 * أوّل صفحةٍ بعد الدخول: الحافظ إلى يومه، ووليّ الأمر إلى أبنائه، ومن له عملٌ آخر إلى /me كما كان.
 */
export function landingAfterLogin(me: { roles: readonly string[]; muddakirStaff?: readonly string[]; isMuddakirHafiz?: boolean }): string {
  const works = !!me.muddakirStaff?.length || me.roles.some((r) => r !== "STUDENT" && r !== "GUARDIAN");
  if (works) return "/me";
  if (me.isMuddakirHafiz) return "/muddakir";
  return me.roles.includes("GUARDIAN") ? "/guardian" : "/me";
}

/**
 * سياقات الدور المتاحة للمبدّل في الشريط العلوي.
 * المستخدم ذو السياق الواحد لا يرى المبدّل.
 */
export function getContexts(roles: readonly string[], muddakirStaff: readonly string[]): UserContext[] {
  const ctxs: UserContext[] = [];
  const hasCircleRole = roles.some((r) => (["SUPER_ADMIN", "CIRCLE_MANAGER", "TEACHER", "RECITER"] as string[]).includes(r));
  if (hasCircleRole) ctxs.push("circles");
  if (muddakirStaff.some((r) => (MUDDAKIR_REDIRECT as readonly string[]).includes(r))) ctxs.push("muddakir");
  if (!ctxs.length) ctxs.push("student");
  return ctxs;
}
