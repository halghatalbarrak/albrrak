import { describe, expect, it } from "vitest";

import { t } from "../index";
import { muddakirAr } from "../ar/muddakir";

// سجلّ القواميس: العربية مرجِعٌ، وما لا تملكه en/ru يرتدّ إليها.

describe("سجلّ القواميس — العربية مرجِعٌ وارتدادٌ إليها", () => {
  it("t بالعربية = القاموس العربيّ حرفاً بحرف", () => {
    expect(t("ar", "muddakir", "programName")).toBe(muddakirAr.programName);
    expect(t("ar", "muddakir", "roleHafiz")).toBe("الحافظ");
  });

  it("en وru ⟵ نصّهما المترجَم", () => {
    expect(t("en", "muddakir", "programName")).toBe("Al-Muddakir");
    expect(t("ru", "muddakir", "programName")).toBe("Аль-Муддакир");
  });

  it("مفتاحٌ مجهول ⟵ يُعاد المفتاح نفسه (لا انهيار)", () => {
    expect(t("ar", "muddakir", "__nope__")).toBe("__nope__");
  });
});
