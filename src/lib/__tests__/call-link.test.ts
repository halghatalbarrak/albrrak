import { describe, expect, it } from "vitest";

import { telLink } from "../call-link";

describe("رابط الاتّصال", () => {
  it("كلّ صيغ الرقم تفتح الرقم الدوليّ نفسه", () => {
    for (const p of ["0500000001", "+966500000001", "966500000001", "00966500000001", "٠٥٠٠٠٠٠٠٠١"]) expect(telLink(p)).toBe("tel:+966500000001");
    expect(telLink("+201000000001")).toBe("tel:+201000000001");
  });
  it("بلا رقمٍ صالح لا رابط", () => {
    for (const p of [null, undefined, "", "123", "0112345678"]) expect(telLink(p)).toBeNull();
  });
});
