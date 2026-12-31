import { describe, it, expect } from "vitest";
import { appshellAr } from "@/i18n/ar/appshell";

describe("appshellAr", () => {
  it("يغطّي جميع المفاتيح", () => {
    const expected: Record<keyof typeof appshellAr, string> = {
      brand: "حلقات الشيخ محمد البراك",
      brandLine1: "حلقات الشيخ",
      brandLine2: "محمد البراك",
      tabPending: "بانتظار القرار",
      search: "بحث ",
      noResults: "لا نتائج.",
      searchHint: "اكتب حرفين فأكثر. جرّب: اسم طالب، أو «حزب 60»، أو «114:1».",
      openMenu: "فتح القائمة",
      account: "الحساب",
      actions: "إجراءات",
      close: "إغلاق",
      signOut: "الخروج",
      dateOrder: "يوم / شهر / سنة",
      baydar: "سوق البيدر",
      myRoles: "صفحات أدوارك",
      home_admin: "الإدارة",
      home_circle: "حلقتي",
      home_muddakir: "مُدَّكِر",
      home_reciter: "اختبارات الحصاد",
      home_exam: "السرد",
      home_donor: "أثر عطائك",
      home_seller: "البيدر",
      home_hafiz: "يومي",
      home_listener: "التسميع",
      home_guardian: "أبنائي",
      home_student: "صفحتي",
      modes: "وضع الإدارة",
      mode_circles: "الحلقات",
      mode_muddakir: "مُدَّكِر",
    };
    expect(appshellAr).toEqual(expected);
  });
});
