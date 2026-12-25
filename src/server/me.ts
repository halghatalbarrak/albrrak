import { serverText } from "@/i18n/server";
import { ProgramKey, type Locale, type MuddakirStaffRole, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { makkahDayDate } from "@/lib/makkah-day";
import { isLocale } from "@/lib/locale";
import { verr } from "./errors";

import { teachesMuddakir } from "./attendance";
import { activeStaffRoles } from "./muddakir-staff";
import { isListener } from "./muddakir-listeners";
import { muddakirProgramId } from "./muddakir-profile";
import { getStudentPosition, getHifzGate } from "./daily-session";
import { getConsolidation, getWeeklyReview } from "./tarseekh";
import { todayTarget, type TodayTarget } from "./today-target";
import { classCalendar } from "./class-days";

// صفحة المستخدم عن نفسه — بلا رقم هوية، بلا بيانات غيره.
export interface MyPage {
  userId: string;
  name: string;
  roles: string[];
  /** رقم جوال المستخدم (للتعبئة المسبقة كرقم الطوارئ وما شابه). */
  phone: string | null;
  /** أدوار المدّكر المُحصَّرة النشطة (§٢) — ليراها الشريط الجانبيّ لمن لا دورَ عامّ له. */
  muddakirStaff: MuddakirStaffRole[];
  /** معلّمٌ في حلقته حفّاظ: يرصدهم في «المُدَّكِر». */
  teachesMuddakir: boolean;
  /** هل المستخدم حافظٌ ملتحقٌ بالمدّكر؟ — لإظهار رابط التطبيق في الشريط الجانبيّ. */
  isMuddakirHafiz: boolean;
  /** مسمّع اليوم القرآنيّ (غير موقوف). */
  isListener: boolean;
  student: { id: string; state: string } | null;
  /** لغة الواجهة المختارة (null ⟵ العربية افتراضيّاً) — لمزامنتها مع cookie اللغة. */
  locale: Locale | null;
}

export async function getMyPage(
  userId: string,
  db: PrismaClient = prisma,
): Promise<MyPage> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true,
      nameAsInId: true,
      roles: true,
      phone: true,
      locale: true,
      student: { select: { id: true, state: true } },
    },
  });
  let isMuddakirHafiz = false;
  if (user.student) {
    try {
      const programId = await muddakirProgramId(db);
      const enrollment = await db.enrollment.findFirst({
        where: { studentId: user.student.id, programId, endedAt: null },
        select: { id: true },
      });
      isMuddakirHafiz = !!enrollment;
    } catch { /* برنامج المدّكر غير مبذور — false افتراضيًا */ }
  }
  return {
    userId: user.id,
    name: user.nameAsInId,
    roles: user.roles,
    phone: user.phone ?? null,
    muddakirStaff: await activeStaffRoles(db, user.id),
    teachesMuddakir: await teachesMuddakir(user, db),
    isMuddakirHafiz,
    isListener: await isListener(user.id, db),
    student: user.student
      ? { id: user.student.id, state: user.student.state }
      : null,
    locale: user.locale,
  };
}

/** يضبط لغة واجهة المستخدم في حسابه (التوطين). القيمة من قائمةٍ صالحة فقط. */
export async function setMyLocale(userId: string, locale: unknown, db: PrismaClient = prisma): Promise<void> {
  if (!isLocale(locale)) throw verr("localeUnsupported");
  await db.user.update({ where: { id: userId }, data: { locale } });
}

// ═══════════════ لوحة الطالب عن نفسه (م٨) ═══════════════
// الطالب يفتح صفحته فيرى حاله فوراً: موضعه (بحدوده، لا برقم حزب — §٨٫٢) · ما رسّخه ·
// ما عليه اليوم · دورة مراجعته، ويقترح النظام: ما يحفظه وما يراجعه. قراءةٌ فقط.

export interface MyStudentSession {
  hasStudent: boolean;
  program: string | null;
  state: string | null;
  started: boolean;
  /** حدود موضعه (كالناس ← الضحى) — بلا رقم حزب (الطالب لا يرى «حزب»، §٨٫٢). */
  positionLabel: string | null;
  /** عدد المقاطع الراسخة (ما رسّخه). */
  raasikhCount: number | null;
  today: { mustRepeat: boolean; repeatRange: string | null; tarseekhCount: number; khums: number } | null;
  weekly: { done: number; required: number; percent: number; complete: boolean } | null;
  suggestions: { memorize: string; review: string } | null;
  /** وجهة اليوم المحسوبة بحدودها (م٤) — الحفظ الجديد المقترح والترسيخ والمراجعة. */
  target: TodayTarget | null;
}

const rangeStr = (r: { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number }) =>
  `${r.fromSurah}:${r.fromAyah} ← ${r.toSurah}:${r.toAyah}`;

export async function getMyStudentSession(
  userId: string,
  db: PrismaClient = prisma,
  today: string = makkahDayDate(new Date()),
): Promise<MyStudentSession> {
  const empty: MyStudentSession = {
    hasStudent: false, program: null, state: null, started: false,
    positionLabel: null, raasikhCount: null, today: null, weekly: null, suggestions: null, target: null,
  };

  const user = await db.user.findUnique({ where: { id: userId }, select: { student: { select: { id: true, state: true } } } });
  const student = user?.student;
  if (!student) return empty;

  const t = await serverText();
  let position;
  try {
    position = await getStudentPosition(student.id, db);
  } catch {
    // غير منتسبٍ لحلقة نشطة — نُظهر حالته فقط.
    return { ...empty, hasStudent: true, state: student.state };
  }

  if (position.program !== ProgramKey.MARAQI) {
    return {
      ...empty, hasStudent: true, program: position.program, state: student.state, started: position.started,
      positionLabel: position.current?.label ?? null,
      suggestions: { memorize: t("meQaidah"), review: "—" },
    };
  }

  const off = !!(await classCalendar(db)).noClass(today);
  const [cons, weekly, gate, target] = await Promise.all([
    getConsolidation(student.id, db),
    getWeeklyReview(student.id, today, db),
    getHifzGate(student.id, today, db),
    todayTarget(student.id, today, db),
  ]);
  const memorize = off ? t("meNoCircle") : gate.mustRepeat && gate.range
    ? t("meRepeat", { range: rangeStr(gate.range) })
    : t("meNew");
  const review = off ? "—" : cons.review.khums > 0
    ? t("meReview", { n: cons.review.khums })
    : t("meNoReview");

  return {
    hasStudent: true, program: position.program, state: student.state, started: position.started,
    positionLabel: position.current?.label ?? null,
    raasikhCount: cons.review.stockCount,
    today: { mustRepeat: gate.mustRepeat, repeatRange: gate.range ? rangeStr(gate.range) : null, tarseekhCount: cons.tarseekh.segments.length, khums: cons.review.khums },
    weekly: { done: weekly.done, required: weekly.required, percent: weekly.percent, complete: weekly.complete },
    suggestions: { memorize, review },
    target: off ? null : target,
  };
}
