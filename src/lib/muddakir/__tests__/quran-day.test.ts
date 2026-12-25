import { describe, expect, it } from "vitest";
import { foldHizb, type HizbEvent, liveMarks, type QuranDayType } from "../quran-day";

let seq = 0;
const ev = (type: QuranDayType, targetId: string | null = null, text: string | null = null): HizbEvent => ({ id: `e${++seq}`, hizb: 1, type, targetId, text });
const doubt = (as?: "RECOVERED" | "MISSED") => { const d = ev("DOUBT"); return as ? [d, ev(as, d.id)] : [d]; };
const many = <T,>(n: number, f: () => T[]) => Array.from({ length: n }, f).flat();

describe("حال الحزب", () => {
  it("استدرك = شكّ، ولم يستدرك = خطأ فقط، وما لم يُحسم لا يُعدّ", () => {
    expect(foldHizb(doubt("RECOVERED"))).toMatchObject({ errors: 0, doubts: 1, status: "active", pending: null });
    expect(foldHizb(doubt("MISSED"))).toMatchObject({ errors: 1, doubts: 0 });
    const [d] = doubt();
    expect(foldHizb([d!])).toMatchObject({ errors: 0, doubts: 0, status: "active", pending: d!.id });
  });

  it("الخطأ الرابع يوقف لا الثالث، والشكّ السادس لا الخامس", () => {
    expect(foldHizb(many(3, () => [ev("ERROR")])).status).toBe("active");
    expect(foldHizb([...many(3, () => [ev("ERROR")]), ...doubt("MISSED")])).toMatchObject({ errors: 4, status: "stopped" });
    expect(foldHizb(many(5, () => doubt("RECOVERED"))).status).toBe("active");
    expect(foldHizb(many(6, () => doubt("RECOVERED"))).status).toBe("stopped");
    expect(foldHizb([...many(3, () => [ev("ERROR")]), ...many(5, () => doubt("RECOVERED"))]).status).toBe("active");
  });

  it("التراجع يعيد الحزب الموقوف والمنتهي، ويلغي الشكّ بما آل إليه", () => {
    const errors = many(4, () => [ev("ERROR")]);
    expect(foldHizb([...errors, ev("UNDO", errors[3]!.id)])).toMatchObject({ errors: 3, status: "active" });
    const done = ev("DONE");
    expect(foldHizb([done]).status).toBe("done");
    expect(foldHizb([done, ev("UNDO", done.id)]).status).toBe("new");
    const missed = doubt("MISSED");
    const all = [...missed, ev("UNDO", missed[0]!.id)];
    expect(foldHizb(all)).toMatchObject({ errors: 0, doubts: 0, status: "new" });
    expect(liveMarks(all)).toEqual([]);
  });

  it("وصول ضغطةٍ متأخّرة لا يغيّر العدّ، وآخر ملاحظةٍ هي الباقية", () => {
    const list = [ev("ERROR"), ...doubt("RECOVERED"), ev("DONE")];
    const pick = ({ errors, doubts, status }: ReturnType<typeof foldHizb>) => ({ errors, doubts, status });
    expect(pick(foldHizb([...list].reverse()))).toEqual(pick(foldHizb(list)));
    expect(foldHizb([ev("NOTE", null, "أ"), ev("NOTE", null, "ب")])).toMatchObject({ note: "ب", status: "new" });
  });
});
