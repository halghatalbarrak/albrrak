// مساعدات بناء استجابات الوضع التجريبي من البيانات الوهمية — لا Prisma، لا Supabase.

import {
  DEMO_CIRCLES,
  DEMO_STUDENTS,
  DEMO_USERS,
  DEMO_MUDDAKIR_HAFIZ,
  DEMO_GUARDIANS,
} from "./data";

const AR = "٠١٢٣٤٥٦٧٨٩";
const ar = (n: number) => String(n).replace(/\d/g, (d) => AR[+d]);

const ROLE_TO_USER_ID: Record<string, string> = {
  SUPER_ADMIN: "demo-super-admin",
  CIRCLE_MANAGER: "demo-circle-manager",
  TEACHER: "demo-teacher",
  MUDDAKIR_MANAGER: "demo-muddakir-manager",
  MUDDAKIR_SUPERVISOR: "demo-muddakir-supervisor",
  GUARDIAN: "demo-guardian",
  STUDENT: "demo-student-13",
  NAMELESS: "demo-nameless",
};

export function getDemoUserForRole(role: string) {
  const id = ROLE_TO_USER_ID[role] ?? "demo-super-admin";
  return DEMO_USERS.find((u) => u.id === id) ?? DEMO_USERS[0];
}

/** /api/me shape */
export function getDemoMePage(role: string) {
  const user = getDemoUserForRole(role);

  const muddakirStaff: string[] = [];
  if (role === "MUDDAKIR_MANAGER") muddakirStaff.push("MUDDAKIR_MANAGER");
  if (role === "MUDDAKIR_SUPERVISOR") muddakirStaff.push("MUDDAKIR_SUPERVISOR");

  const isMuddakirHafiz = role === "STUDENT";
  const student =
    role === "STUDENT" ? { id: "s-14", state: "IN_MARAQI" } : null;

  return {
    userId: user.id,
    name: user.fullName,
    roles: user.roles,
    phone: user.phone,
    muddakirStaff,
    isMuddakirHafiz,
    student,
    locale: null,
    impersonating: false,
    previewMode: false,
  };
}

/** /api/admin/circles shape */
export function getDemoAdminCirclesResponse() {
  const circles = DEMO_CIRCLES.map((c) => {
    const students = DEMO_STUDENTS.filter((s) => s.circleId === c.id);
    const maraqi = students.filter((s) => s.defaultProgram === "MARAQI").length;
    const qaidah = students.filter(
      (s) => s.defaultProgram === "QAIDAH_MADANIYYAH",
    ).length;
    const programCounts: { programKey: string; n: number }[] = [];
    if (maraqi > 0) programCounts.push({ programKey: "MARAQI", n: maraqi });
    if (qaidah > 0)
      programCounts.push({ programKey: "QAIDAH_MADANIYYAH", n: qaidah });
    return {
      id: c.id,
      nameAr: c.name,
      timeSlot: c.slot,
      gender: c.gender,
      programCounts,
      teacherName: c.teacherName,
      location: c.location,
      studentCount: students.length,
    };
  });
  const programs = [
    { id: "prog-maraqi", nameAr: "مراقي", key: "MARAQI" },
    { id: "prog-qaidah", nameAr: "القاعدة المدنية", key: "QAIDAH_MADANIYYAH" },
  ];
  const teachers = [
    { id: "teacher-1", nameAsInId: "أحمد محمد الغامدي" },
    { id: "teacher-2", nameAsInId: "خالد عبد الله الزهراني" },
  ];
  return { circles, programs, teachers };
}

/** /api/summary shape */
export function getDemoSummary(role: string) {
  if (role === "SUPER_ADMIN" || role === "CIRCLE_MANAGER") {
    return {
      scope: "manager",
      greeting: "منصّة حلقات البراك في الوضع التجريبي",
      nextStep: {
        title: "راجع حضور اليوم",
        cta: "الحضور والغياب",
        href: "/admin/attendance",
        tone: "primary",
      },
      cards: [
        {
          key: "circles",
          label: "الحلقات",
          value: ar(DEMO_CIRCLES.length),
          tone: "primary",
          href: "/admin/circles",
        },
        {
          key: "students",
          label: "الطلاب",
          value: ar(DEMO_STUDENTS.length),
          tone: "bronze",
          href: "/admin/students",
        },
        {
          key: "attendance",
          label: "حضور اليوم",
          value: `${ar(20)}/${ar(28)}`,
          hint: "٧١٪",
          tone: "success",
          href: "/admin/attendance",
        },
        {
          key: "pending",
          label: "طلبات معلّقة",
          value: ar(3),
          tone: "danger",
          href: "/admin/applications",
        },
      ],
      meta: { teacherCircleCount: 2 },
    };
  }

  if (role === "TEACHER") {
    return {
      scope: "teacher",
      greeting: "جلستك اليوم في انتظارك",
      nextStep: {
        title: "رفع حضور حلقة أبو بكر الصدّيق",
        cta: "رفع الحضور",
        href: "/admin/attendance",
        tone: "primary",
      },
      cards: [
        {
          key: "students",
          label: "طلابي",
          value: ar(12),
          tone: "primary",
          href: "/admin/students",
        },
        {
          key: "attendance",
          label: "حضور اليوم",
          value: `${ar(10)}/${ar(12)}`,
          hint: "٨٣٪",
          tone: "success",
          href: "/admin/attendance",
        },
      ],
      meta: { teacherCircleCount: 1 },
    };
  }

  if (role === "MUDDAKIR_MANAGER" || role === "MUDDAKIR_SUPERVISOR") {
    return {
      scope: "manager",
      greeting: "مركز مُدَّكِر",
      nextStep: {
        title: `${ar(DEMO_MUDDAKIR_HAFIZ.length)} حافظاً منتسباً`,
        cta: "إدارة الحفّاظ",
        href: "/muddakir/admin",
        tone: "primary",
      },
      cards: [
        {
          key: "hafiz",
          label: "الحفّاظ",
          value: ar(DEMO_MUDDAKIR_HAFIZ.length),
          tone: "primary",
          href: "/muddakir/admin",
        },
      ],
      meta: {},
    };
  }

  if (role === "GUARDIAN") {
    return {
      scope: "student",
      greeting: "متابعة أبنائك",
      nextStep: {
        title: "راجع آخر جلسة",
        cta: "متابعة الأبناء",
        href: "/guardian",
        tone: "primary",
      },
      cards: [
        {
          key: "sons",
          label: "أبنائي المسجّلون",
          value: ar(2),
          tone: "primary",
          href: "/guardian",
        },
      ],
      meta: {},
    };
  }

  // STUDENT / NAMELESS
  return {
    scope: "student",
    greeting: "واصل في مسيرتك القرآنيّة",
    nextStep: {
      title: "الوحدة الحاليّة: البقرة",
      cta: "متابعة الحفظ",
      href: "/mushaf",
      tone: "bronze",
    },
    cards: [
      {
        key: "points",
        label: "نقاطي",
        value: ar(1250),
        tone: "bronze",
        href: "/bidder",
      },
    ],
    meta: {},
  };
}

/** /api/students shape */
export function getDemoStudentsResponse() {
  return DEMO_STUDENTS.map((s) => {
    const guardian = DEMO_GUARDIANS.find((g) => g.id === s.guardianId);
    const circle = DEMO_CIRCLES.find((c) => c.id === s.circleId);
    return {
      id: s.id,
      nameAsInId: s.fullName,
      age: s.age,
      state: "IN_MARAQI",
      program: s.defaultProgram,
      circleId: s.circleId,
      circleName: circle?.name ?? null,
      guardianName: guardian?.fullName ?? null,
      guardianPhone: guardian?.phone ?? null,
      points: 0,
    };
  });
}
