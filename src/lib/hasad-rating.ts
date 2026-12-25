// الحصاد (MARAQI_RULES الحكم ١٠) — ثوابتُ وأنواعٌ تُشارَك بين الواجهة والخادم.
// والمرتبة المعتمدة التي ينجح بها الطالب للحكم ٧ (hasad-grading).

/** أنواع الحصاد التي توقف الحفظ الجديد، بترتيب عرضها. */
export const CASE_KINDS = ["HIZB", "STAGE", "SEASONAL", "EMERGENCY"] as const;
export type CaseKind = (typeof CASE_KINDS)[number];
/** والقرعة للتدريب: لا توقف ولا تعاقب. */
export type HasadKind = CaseKind | "DRAW";

/** محاولاتٌ ثلاث لكلّ حصاد؛ وبرسوب الثالثة يبدأ من الفاتحة. */
export const MAX_ATTEMPTS = 3;

export interface HasadSettings {
  /** عدد أوجه حصاد القرعة. */
  drawFaces: number;
  /** ما يُخصم من النقاط برسوب المحاولة الثالثة. */
  failPenalty: number;
}

export const DEFAULT_HASAD_SETTINGS: HasadSettings = { drawFaces: 5, failPenalty: 1000 };

/** من يجوز للإدارة أن توكله بالحصاد الطارئ (التفويض للأدوار لا للأفراد — DESIGN §٣٫٣). */
export const EMERGENCY_DELEGATES = ["RECITER", "TEACHER"] as const;
export type EmergencyDelegate = (typeof EMERGENCY_DELEGATES)[number];
