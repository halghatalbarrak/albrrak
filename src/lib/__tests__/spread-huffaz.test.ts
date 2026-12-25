import { describe, expect, it } from "vitest";

import { spreadHuffaz } from "../spread-huffaz";

const h = (i: number, userId = `u${i}`) => ({ studentId: `h${i}`, userId });

describe("توزيع الحفّاظ على المشرفين", () => {
  it("الأقلّ حِملاً أوّلاً، ولا يتجاوز أحدٌ حدّه، ومن لا مكان له لا يظهر", () => {
    const plan = spreadHuffaz([h(1), h(2), h(3), h(4)], [{ id: "a", load: 2, max: 4 }, { id: "b", load: 0, max: 1 }]);
    expect(plan).toEqual([{ studentId: "h1", supervisorId: "b" }, { studentId: "h2", supervisorId: "a" }, { studentId: "h3", supervisorId: "a" }]);
  });
  it("لا يُسند الحافظ إلى نفسه", () => {
    expect(spreadHuffaz([h(1, "a")], [{ id: "a", load: 0, max: 4 }])).toEqual([]);
  });
});
