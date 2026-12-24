import { describe, expect, it } from "vitest";
import { guardianMessage, whatsappLink } from "../guardian-message";

const about = { name: "طالب تجريبي", circleName: "حلقة تجريبية", days: 4, female: false };

describe("رسالة وليّ الأمر", () => {
  it("الغياب، وتأنيثها", () => {
    expect(guardianMessage({ ...about, reason: "ABSENT" })).toBe("السلام عليكم ورحمة الله. حبينا نطمئن على ابنكم طالب تجريبي، غاب عن حلقة تجريبية من ٤ أيام. عسى المانع خير؟ ننتظره، وإذا عنده عذر علمونا الله يجزاكم خير.");
    expect(guardianMessage({ ...about, name: "طالبة تجريبية", female: true, reason: "ABSENT" })).toBe("السلام عليكم ورحمة الله. حبينا نطمئن على ابنتكم طالبة تجريبية، غابت عن حلقة تجريبية من ٤ أيام. عسى المانع خير؟ ننتظرها، وإذا عندها عذر علمونا الله يجزاكم خير.");
  });
  it("توقّف الحفظ، وتأنيثها", () => {
    expect(guardianMessage({ ...about, reason: "NO_HIFZ" })).toBe("السلام عليكم ورحمة الله. ابنكم طالب تجريبي في حلقة تجريبية ما أخذ حفظ جديد من ٤ أيام. نبغى تعاونكم معنا: خلوه يراجع ويحضّر درسه في البيت، ولو ربع ساعة كل يوم. الله يبارك فيه.");
    expect(guardianMessage({ ...about, female: true, reason: "NO_HIFZ" })).toMatch(/ابنتكم .* ما أخذت .* خلوها تراجع وتحضّر درسها .* فيها\.$/);
  });
  it("العدد بصيغته: يومين، و٣ أيام، و١٢ يوم؛ والحلقة تُسمّى حلقة", () => {
    const days = (n: number) => guardianMessage({ ...about, reason: "ABSENT", days: n, circleName: "تجريبية" });
    expect(days(2)).toContain("عن حلقة تجريبية من يومين.");
    expect(days(3)).toContain("من ٣ أيام.");
    expect(days(12)).toContain("من ١٢ يوم.");
  });
  it("رابط واتساب يحمل النصّ كما هو", () => {
    expect(decodeURIComponent(whatsappLink("966500000000", "سطر\nوآخر؟").split("?text=")[1])).toBe("سطر\nوآخر؟");
  });
});
