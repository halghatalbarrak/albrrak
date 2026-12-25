import { describe, expect, it } from "vitest";
import { distribute, mayVisit, nextSegment, type Waiting } from "../quran-day-live";

const w = (id: string, visited = "", since = 0, pinnedTo: string | null = null): Waiting => ({ id, visited: [...visited], since, pinnedTo });
const go = (waiting: Waiting[], free: string, present = free) => Object.fromEntries(distribute(waiting, [...free], [...present]).map((x) => [x.student, x.listener]));

describe("التوزيع الحيّ", () => {
  it("المقطع جزءان على الأكثر، من أوّل ما بقي", () => {
    expect(nextSegment([1, 1, 2, 2, 3])).toEqual([1, 2]);
    expect(nextSegment([5, 5])).toEqual([5]);
    expect(nextSegment([])).toEqual([]);
  });

  it("لا يعود إلى مسمّعٍ قبل المرور على الجميع، ولو كان غيره مشغولاً", () => {
    expect(go([w("a", "1")], "1", "12")).toEqual({});
    expect(go([w("a", "1")], "12")).toEqual({ a: "2" });
    expect(go([w("a", "12")], "2", "12")).toEqual({ a: "2" });
    expect(go([w("a", "121")], "1", "12")).toEqual({});
    // مسمّعٌ وصل متأخّراً: يُمرّ عليه أوّلاً. ومن انصرف لا يُنتظر.
    expect(mayVisit(w("a", "12"), "1", ["1", "2", "3"])).toBe(false);
    expect(mayVisit(w("a", "12"), "3", ["1", "2", "3"])).toBe(true);
    expect(go([w("a", "1")], "1")).toEqual({ a: "1" });
  });

  it("الأقلّ مروراً ثمّ الأقدم انتظاراً، ومن أرسله المدير قبلهم وإلى لوحته وحدها", () => {
    expect(go([w("a", "2", 1), w("late", "", 9), w("b", "", 5)], "1", "12")).toEqual({ b: "1" });
    expect(go([w("b", "", 5), w("p", "1", 9, "1")], "1", "12")).toEqual({ p: "1" });
    expect(go([w("p", "", 0, "2")], "1", "12")).toEqual({});
  });

  it("لا يبقى مسمّعٌ فارغاً ومن يصلح له منتظر", () => {
    // a يصلح للاثنين، وb لا يصلح إلّا للأوّل: يُبدَّل مكان a.
    expect(go([w("a", "", 1), w("b", "2", 2)], "12")).toEqual({ a: "2", b: "1" });
    expect(go([w("a"), w("b"), w("c")], "12")).toEqual({ a: "1", b: "2" });
    expect(distribute([], ["1"], ["1"])).toEqual([]);
  });
});
