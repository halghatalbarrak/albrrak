import { describe, expect, it } from "vitest";
import { chartOrder, dayColumns, newestFirst, upcomingFirst } from "../date-order";

const DAYS = ["2026-01-18", "2026-01-19", "2026-01-20", "2026-01-21", "2026-01-22", "2026-01-25"];
const self = (d: string) => d;

describe("ترتيب العرض بالتاريخ", () => {
  it("أعمدة الأيّام: اليوم أوّلاً ثمّ الأقدم، بلا أيّامٍ قادمة", () => {
    expect(dayColumns(DAYS, "2026-01-20")).toEqual(["2026-01-20", "2026-01-19", "2026-01-18"]);
  });
  it("واليوم ليس يوم حلقة (السبت): آخر يوم حلقةٍ أوّلاً", () => {
    expect(dayColumns(DAYS, "2026-01-24")[0]).toBe("2026-01-22");
    expect(dayColumns(DAYS, "2026-01-01")).toEqual([]);
  });
  it("القائمة: الأحدث أوّلاً، وتقبل التاريخ نصّاً أو Date، ولا تمسّ الأصل", () => {
    const rows = [{ at: "2026-01-18T10:00:00Z" }, { at: new Date("2026-01-18T12:00:00Z") }];
    expect(newestFirst(rows, (r) => r.at)[0]).toBe(rows[1]);
    expect(newestFirst(DAYS, self)[0]).toBe("2026-01-25");
    expect(DAYS[0]).toBe("2026-01-18");
  });
  it("الرسم: الأقدم يساراً والأحدث يميناً", () => {
    expect(chartOrder([...DAYS].reverse(), self)).toEqual(DAYS);
  });
  it("المواعيد القادمة: الأقرب أوّلاً، ثمّ الماضي والأحدث أوّلاً؛ والجاري ليس ماضياً", () => {
    expect(upcomingFirst(DAYS, self, "2026-01-20")).toEqual(["2026-01-20", "2026-01-21", "2026-01-22", "2026-01-25", "2026-01-19", "2026-01-18"]);
    const running = { from: "2026-01-10", to: "2026-01-21" }, past = { from: "2026-01-12", to: "2026-01-13" }, next = { from: "2026-01-22", to: "2026-01-23" };
    expect(upcomingFirst([past, next, running], (x) => x.from, "2026-01-20", (x) => x.to)).toEqual([running, next, past]);
  });
});
