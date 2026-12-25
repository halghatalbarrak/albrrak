import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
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

  it("مع حروف الجرّ والعطف، ولا يمسّ الآية", () => {
    const show = (x: string) => dataText(x, "ar", (k) => k);
    expect(["التحق بالمُدَّكِر", "للمدّكر", "والمدكر", "وبالمدكر"].map(show)).toEqual(["التحق بمُدَّكِر", "لمُدَّكِر", "ومُدَّكِر", "وبمُدَّكِر"]);
    expect(show("فَهَلْ مِن مُّدَّكِرٍ")).toBe("فَهَلْ مِن مُّدَّكِرٍ");
  });

  it("لا «المُدَّكِر» في أيّ نصٍّ من نصوص المنصّة", () => {
    const root = path.join(process.cwd(), "src");
    const found = (readdirSync(root, { recursive: true }) as string[])
      .filter((f) => /\.(ts|tsx|css)$/.test(f) && !f.endsWith("program-name.test.ts"))
      .filter((f) => /(ال|لل)مدكر(?![\u0621-\u064A])/.test(readFileSync(path.join(root, f), "utf8").normalize("NFD").replace(/\p{M}/gu, "")));
    expect(found).toEqual([]);
  });
});
