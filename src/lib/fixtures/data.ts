// بيانات وهميّة للوضع التجريبيّ — لا تُستخدم أبداً في الإنتاج.

export type DemoCircle = {
  id: string;
  name: string;
  slot: "ASR" | "MAGHRIB" | "ISHA";
  gender: "MALE" | "FEMALE";
  location: string | null;
  defaultProgram: "MARAQI" | "QAIDAH_MADANIYYAH" | null;
  teacherName: string | null;
  teacherId: string | null;
  studentCount: number;
};

export type DemoStudent = {
  id: string;
  fullName: string;
  age: number;
  circleId: string;
  defaultProgram: "MARAQI" | "QAIDAH_MADANIYYAH";
  guardianId: string | null;
};

export type DemoUser = {
  id: string;
  fullName: string;
  roles: string[];
  phone: string | null;
  email: string | null;
};

export type DemoHafiz = {
  id: string;
  fullName: string;
  stage: number;
  circleId: string;
};

export type DemoProduct = {
  id: string;
  name: string;
  priceHalala: number;
  stock: number;
};

export const DEMO_CIRCLES: DemoCircle[] = [
  {
    id: "circle-1",
    name: "أبو بكر الصدّيق",
    slot: "ASR",
    gender: "MALE",
    location: "المبنى الشمالي",
    defaultProgram: "MARAQI",
    teacherName: "أحمد محمد الغامدي",
    teacherId: "teacher-1",
    studentCount: 12,
  },
  {
    id: "circle-2",
    name: "عمر بن الخطّاب",
    slot: "ASR",
    gender: "MALE",
    location: "المبنى الجنوبي",
    defaultProgram: "QAIDAH_MADANIYYAH",
    teacherName: "خالد عبد الله الزهراني",
    teacherId: "teacher-2",
    studentCount: 8,
  },
  {
    id: "circle-3",
    name: "عثمان بن عفّان",
    slot: "MAGHRIB",
    gender: "MALE",
    location: null,
    defaultProgram: "MARAQI",
    teacherName: null,
    teacherId: null,
    studentCount: 8,
  },
];

export const DEMO_STUDENTS: DemoStudent[] = [
  // حلقة القاعدة (٨ طلاب — circle-2)
  { id: "s-01", fullName: "فيصل عبد الرحمن الشمري", age: 7,  circleId: "circle-2", defaultProgram: "QAIDAH_MADANIYYAH", guardianId: "g-01" },
  { id: "s-02", fullName: "يوسف سعد القحطاني",      age: 8,  circleId: "circle-2", defaultProgram: "QAIDAH_MADANIYYAH", guardianId: "g-02" },
  { id: "s-03", fullName: "عبد الله ناصر العتيبي",  age: 8,  circleId: "circle-2", defaultProgram: "QAIDAH_MADANIYYAH", guardianId: "g-03" },
  { id: "s-04", fullName: "محمد فهد الدوسري",       age: 9,  circleId: "circle-2", defaultProgram: "QAIDAH_MADANIYYAH", guardianId: "g-04" },
  { id: "s-05", fullName: "إبراهيم خالد المطيري",   age: 9,  circleId: "circle-2", defaultProgram: "QAIDAH_MADANIYYAH", guardianId: "g-05" },
  { id: "s-06", fullName: "سلطان أحمد الحربي",      age: 10, circleId: "circle-2", defaultProgram: "QAIDAH_MADANIYYAH", guardianId: "g-06" },
  { id: "s-07", fullName: "عبد العزيز علي الغامدي", age: 10, circleId: "circle-2", defaultProgram: "QAIDAH_MADANIYYAH", guardianId: "g-07" },
  { id: "s-08", fullName: "راشد مشعل البقمي",       age: 11, circleId: "circle-2", defaultProgram: "QAIDAH_MADANIYYAH", guardianId: "g-08" },

  // حلقة أبو بكر (١٢ طالب — circle-1)
  { id: "s-09", fullName: "بندر نايف الجهني",       age: 11, circleId: "circle-1", defaultProgram: "MARAQI", guardianId: "g-09" },
  { id: "s-10", fullName: "صالح عمر الزهراني",      age: 11, circleId: "circle-1", defaultProgram: "MARAQI", guardianId: "g-10" },
  { id: "s-11", fullName: "تركي وليد القرني",       age: 12, circleId: "circle-1", defaultProgram: "MARAQI", guardianId: "g-11" },
  { id: "s-12", fullName: "حمزة سلمان العمري",      age: 12, circleId: "circle-1", defaultProgram: "MARAQI", guardianId: "g-12" },
  { id: "s-13", fullName: "معاذ عبد الله الغامدي",  age: 12, circleId: "circle-1", defaultProgram: "MARAQI", guardianId: "g-01" },
  { id: "s-14", fullName: "أيمن محمد الأسمري",      age: 13, circleId: "circle-1", defaultProgram: "MARAQI", guardianId: "g-02" },
  { id: "s-15", fullName: "زياد عبد الرحمن السبيعي",age: 13, circleId: "circle-1", defaultProgram: "MARAQI", guardianId: "g-03" },
  { id: "s-16", fullName: "أنس ماجد الحازمي",       age: 13, circleId: "circle-1", defaultProgram: "MARAQI", guardianId: "g-04" },
  { id: "s-17", fullName: "عمر سعيد الشهري",        age: 14, circleId: "circle-1", defaultProgram: "MARAQI", guardianId: "g-05" },
  { id: "s-18", fullName: "محمد عبد العزيز الغنيم", age: 14, circleId: "circle-1", defaultProgram: "MARAQI", guardianId: "g-06" },
  { id: "s-19", fullName: "خالد إبراهيم الرشيدي",   age: 14, circleId: "circle-1", defaultProgram: "MARAQI", guardianId: "g-07" },
  { id: "s-20", fullName: "وليد عيسى الغامدي",      age: 15, circleId: "circle-1", defaultProgram: "MARAQI", guardianId: "g-08" },

  // حلقة عثمان (٨ طلاب — circle-3)
  { id: "s-21", fullName: "عبد الرحمن فاروق الحسن", age: 11, circleId: "circle-3", defaultProgram: "MARAQI", guardianId: "g-09" },
  { id: "s-22", fullName: "نواف سليمان الوادعي",    age: 12, circleId: "circle-3", defaultProgram: "MARAQI", guardianId: "g-10" },
  { id: "s-23", fullName: "جاسم علي الهاجري",       age: 12, circleId: "circle-3", defaultProgram: "MARAQI", guardianId: "g-11" },
  { id: "s-24", fullName: "حسن محمود الكندي",       age: 13, circleId: "circle-3", defaultProgram: "MARAQI", guardianId: "g-12" },
  { id: "s-25", fullName: "يزيد صالح السلمي",       age: 13, circleId: "circle-3", defaultProgram: "MARAQI", guardianId: "g-01" },
  { id: "s-26", fullName: "دانيال ريان الغامدي",    age: 14, circleId: "circle-3", defaultProgram: "MARAQI", guardianId: "g-02" },
  { id: "s-27", fullName: "بدر عبد الله الشمري",    age: 14, circleId: "circle-3", defaultProgram: "MARAQI", guardianId: "g-03" },
  { id: "s-28", fullName: "كريم حمد البلوي",        age: 15, circleId: "circle-3", defaultProgram: "MARAQI", guardianId: "g-04" },
];

export const DEMO_USERS: DemoUser[] = [
  { id: "demo-super-admin",          fullName: "محمد البراك",          roles: ["SUPER_ADMIN"],                   phone: "0501234567", email: null },
  { id: "demo-circle-manager",       fullName: "أحمد محمد الغامدي",    roles: ["CIRCLE_MANAGER", "TEACHER"],     phone: "0509876543", email: null },
  { id: "demo-teacher",              fullName: "خالد عبد الله الزهراني",roles: ["TEACHER"],                      phone: "0507654321", email: null },
  { id: "demo-muddakir-manager",     fullName: "عبد الرحمن السيف",      roles: ["MUDDAKIR_MANAGER"],              phone: "0506543210", email: null },
  { id: "demo-muddakir-supervisor",  fullName: "فيصل العمر",            roles: ["MUDDAKIR_SUPERVISOR"],           phone: "0505432109", email: null },
  { id: "demo-guardian",             fullName: "ناصر علي القحطاني",     roles: ["GUARDIAN"],                     phone: "0504321098", email: null },
  { id: "demo-student-13",           fullName: "أيمن محمد الأسمري",     roles: ["STUDENT"],                      phone: null,         email: null },
  { id: "demo-nameless",             fullName: "",                      roles: ["STUDENT"],                      phone: null,         email: null },
];

export const DEMO_GUARDIANS = [
  { id: "g-01", fullName: "علي فيصل الشمري",          phone: "0501111001" },
  { id: "g-02", fullName: "سعد يوسف القحطاني",        phone: "0501111002" },
  { id: "g-03", fullName: "ناصر عبد الله العتيبي",    phone: "0501111003" },
  { id: "g-04", fullName: "فهد محمد الدوسري",         phone: "0501111004" },
  { id: "g-05", fullName: "خالد إبراهيم المطيري",     phone: "0501111005" },
  { id: "g-06", fullName: "أحمد سلطان الحربي",        phone: "0501111006" },
  { id: "g-07", fullName: "عبد الله عبد العزيز الغامدي", phone: "0501111007" },
  { id: "g-08", fullName: "مشعل راشد البقمي",         phone: "0501111008" },
  { id: "g-09", fullName: "نايف بندر الجهني",         phone: "0501111009" },
  { id: "g-10", fullName: "عمر صالح الزهراني",        phone: "0501111010" },
  { id: "g-11", fullName: "وليد تركي القرني",         phone: "0501111011" },
  { id: "g-12", fullName: "سلمان حمزة العمري",        phone: "0501111012" },
];

export const DEMO_MUDDAKIR_HAFIZ: DemoHafiz[] = [
  { id: "h-01", fullName: "عبد الله ماجد السلمي",    stage: 1, circleId: "circle-1" },
  { id: "h-02", fullName: "يحيى طارق الغامدي",       stage: 1, circleId: "circle-1" },
  { id: "h-03", fullName: "بكر سعيد المطيري",        stage: 1, circleId: "circle-1" },
  { id: "h-04", fullName: "صالح عادل القحطاني",      stage: 1, circleId: "circle-1" },
  { id: "h-05", fullName: "معاذ فاروق الشهري",       stage: 1, circleId: "circle-2" },
  { id: "h-06", fullName: "خالد رامي الزهراني",      stage: 1, circleId: "circle-2" },
  { id: "h-07", fullName: "إبراهيم جاسم الحربي",    stage: 1, circleId: "circle-2" },
  { id: "h-08", fullName: "محمد فيصل الرشيدي",      stage: 1, circleId: "circle-2" },
  { id: "h-09", fullName: "وليد عمر الحازمي",        stage: 1, circleId: "circle-3" },
  { id: "h-10", fullName: "أيمن نواف الكندي",        stage: 1, circleId: "circle-3" },
  { id: "h-11", fullName: "زياد حسن السبيعي",        stage: 1, circleId: "circle-3" },
  { id: "h-12", fullName: "ريان دانيال البلوي",      stage: 1, circleId: "circle-3" },
];

export const DEMO_SUPERVISORS = [
  { id: "demo-muddakir-manager",    fullName: "عبد الرحمن السيف",  supervisorType: "full" },
  { id: "demo-muddakir-supervisor", fullName: "فيصل العمر",        supervisorType: "full" },
];

export const DEMO_PRODUCTS: DemoProduct[] = [
  { id: "prod-1", name: "مصحف التجويد الملوّن",     priceHalala: 3500, stock: 50 },
  { id: "prod-2", name: "قلم التسميع الذكيّ",       priceHalala: 8900, stock: 20 },
  { id: "prod-3", name: "كتاب القاعدة المدنيّة",    priceHalala: 1200, stock: 100 },
  { id: "prod-4", name: "حافظة القرآن الجلديّة",    priceHalala: 2500, stock: 35 },
  { id: "prod-5", name: "سبحة ديجيتال",             priceHalala: 1500, stock: 60 },
  { id: "prod-6", name: "كتاب المتشابهات",          priceHalala: 1800, stock: 45 },
];

export const DEMO_FREE_EVENT = {
  id: "event-free-1",
  title: "مسابقة ختم القرآن الكريم",
  description: "مسابقةٌ سنويّةٌ لطلاب الحلقات في ختم القرآن الكريم كاملاً.",
  priceHalala: 0,
  capacity: 100,
  registeredCount: 42,
};
