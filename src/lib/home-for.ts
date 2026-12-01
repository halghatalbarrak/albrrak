// منطق الصفحة الرئيسية لمستخدمٍ بأكثر من دور — دالّةٌ نقيّةٌ قابلةٌ للاختبار.
// المدخلات وحدها تكفي (لا قاعدة بيانات): الأدوار + وظيفة المدّكر + هل للمعلّم حلقة.
//
// الأولوية: مدير المنصّة > معلّم بحلقة > مدير مُدّكِر > معلّم بلا حلقة > مُسمِّع > طالب.
// معلّمٌ بلا حلقة + مدير مُدّكِر → مركز المدّكر (لا شاشة فارغة).

/** سياق الدور النشط — يُخزَّن في localStorage ويُحدَّد عبر مبدّل الأدوار. */
export type UserContext = "circles" | "muddakir" | "reciter" | "student";

export interface HomeForInput {
  roles: readonly string[];
  muddakirStaff: readonly string[];
  /**
   * هل للمعلّم حلقةٌ نشطة؟
   * - true  → لوحة المعلّم
   * - false → تُطبَّق قاعدة «لا شاشة فارغة» (إن كان مدير مُدّكِر: وجّهه)
   * - undefined → البيانات لم تُحمَّل بعد → لوحة المعلّم مؤقّتًا
   */
  teacherHasCircles?: boolean;
}

const CIRCLE_ADMIN = ["SUPER_ADMIN", "CIRCLE_MANAGER"] as const;
const MUDDAKIR_MANAGE = ["MANAGER", "ADMIN"] as const;

/**
 * الصفحة الرئيسية الموصى بها حسب الدور والتكليف.
 * @returns redirect — مسار التحويل الفوريّ، أو null للوحة الرئيسية الاعتياديّة.
 * @returns context — السياق الافتراضيّ لمبدّل الأدوار.
 */
export function homeFor(input: HomeForInput): { redirect: string | null; context: UserContext } {
  const { roles, muddakirStaff, teacherHasCircles } = input;
  const supervises = roles.some((r) => (CIRCLE_ADMIN as readonly string[]).includes(r));
  const isTeacher = roles.includes("TEACHER");
  const isMuddakirManager = muddakirStaff.some((r) => (MUDDAKIR_MANAGE as readonly string[]).includes(r));
  const isReciter = roles.includes("RECITER");

  // مدير المنصّة → لوحة المدير دائمًا
  if (supervises) return { redirect: null, context: "circles" };

  // معلّمٌ بحلقة → لوحة المعلّم
  if (isTeacher && teacherHasCircles === true) return { redirect: null, context: "circles" };

  // معلّمٌ بلا حلقة + مدير مُدّكِر → مركز المدّكر (لا شاشة «لم تُسنَد إليك حلقةٌ بعد»)
  if (isTeacher && teacherHasCircles === false && isMuddakirManager) {
    return { redirect: "/admin/muddakir", context: "muddakir" };
  }

  // طاقم مُدّكِر فقط (بلا دورٍ عامّ) — مثل muddakirLanding لكن أشمل
  if (isMuddakirManager && roles.length === 0) {
    return { redirect: "/admin/muddakir", context: "muddakir" };
  }

  // بيانات الحلقة لم تُحمَّل بعد → لوحة المعلّم مؤقّتًا
  if (isTeacher) return { redirect: null, context: "circles" };

  if (isReciter) return { redirect: null, context: "reciter" };

  return { redirect: null, context: "student" };
}

/**
 * سياقات الدور المتاحة للمبدّل في الشريط العلوي.
 * المستخدم ذو السياق الواحد لا يرى المبدّل.
 */
export function getContexts(roles: readonly string[], muddakirStaff: readonly string[]): UserContext[] {
  const ctxs: UserContext[] = [];
  const hasCircleRole = roles.some((r) => (["SUPER_ADMIN", "CIRCLE_MANAGER", "TEACHER", "RECITER"] as string[]).includes(r));
  if (hasCircleRole) ctxs.push("circles");
  if (muddakirStaff.some((r) => (MUDDAKIR_MANAGE as readonly string[]).includes(r))) ctxs.push("muddakir");
  if (!ctxs.length) ctxs.push("student");
  return ctxs;
}
