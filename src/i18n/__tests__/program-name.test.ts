import { describe, expect, it } from "vitest";

import { dataText } from "../data-text";

describe("اسم البرنامج المحفوظ في القاعدة", () => {
  it("يُعرض «مُدَّكِر» بلا «ال»، ولا يمسّ غيره", () => {
    const same = (k: string) => k;
    for (const stored of ["المُدَّكِر", "المدّكر", "المدكر"]) expect(dataText(stored, "ar", same)).toBe("مُدَّكِر");
    expect(dataText("عكس تأكيد أسبوع المُدَّكِر 2026-01-01", "ar", same)).toBe("عكس تأكيد أسبوع مُدَّكِر 2026-01-01");
    expect(dataText("المدّثّر", "ar", same)).toBe("المدّثّر");
    expect(dataText("المُدَّكِر", "en", (k) => (k === "مدكر" ? "Muddakir" : k))).toBe("Muddakir");
  });
});
