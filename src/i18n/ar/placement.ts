/** تسكين الطلاب في الحلقات. */
export const placementAr = {
  title: "تسكين الطلاب",
  intro: "هنا من اجتاز ما يلزمه وبقيت له الحلقة. لا يظهر من ينتظر القبول أو اختبار القراءة واعتماد المدير، ولا يُنقل من هنا طالب من حلقته.",
  waiting: "بانتظار حلقة ({n})",
  noneWaiting: "لا أحد بانتظار حلقة الآن.",
  position: "في الحلقة وينقصهم تحديد الموضع ({n})",
  setPosition: "حدّد موضعه",
  years: "{n} سنة",
  circle: "الحلقة",
  pick: "اختر الحلقة",
  place: "سكّن في {x}",
  placeShort: "سكّن",
  placed: "سُكّن {x} في {c}.",
  recent: "آخر من سُكّن",
  by: "سكّنه {x} · {d}",
  MARAQI: "مراقي",
  QAIDAH_MADANIYYAH: "القاعدة المدنية",
  MUDDAKIR: "مُدَّكِر",
  failed: "لم يتم. حاول مرة أخرى.",
  loadFailed: "تعذّر التحميل، أو لا صلاحية لك في التسكين.",
  retry: "إعادة المحاولة",
} as const;

export type PlacementKey = keyof typeof placementAr;
