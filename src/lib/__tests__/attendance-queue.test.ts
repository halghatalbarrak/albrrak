import { describe, expect, it } from "vitest";

import { overlayMarks, withMark, withoutMark, type QueuedMark } from "../attendance-queue";

const mark = (studentId: string, status: string, extra: Partial<QueuedMark> = {}): QueuedMark => ({ circleId: "c1", studentId, date: "2026-12-24", status, ...extra });
const board = [{ studentId: "s1", attendanceStatus: null }, { studentId: "s2", attendanceStatus: "ABSENT_UNEXCUSED" }] as { studentId: string; attendanceStatus: string | null }[];

describe("طابور الرصد في الجهاز", () => {
  it("لكلّ طالبٍ ويومٍ علامةٌ واحدة، والأحدث تغلب", () => {
    const q = withMark(withMark([], mark("s1", "PRESENT")), mark("s1", "LATE"));
    expect(q).toEqual([mark("s1", "LATE")]);
    expect(withMark(q, mark("s1", "PRESENT", { date: "2026-12-23" }))).toHaveLength(2);
    expect(withoutMark(q, { studentId: "s1", date: "2026-12-24" })).toEqual([]);
  });

  it("المنتظر يظهر في قائمة حلقته ويومه وحدهما، ومن لم يُؤشَّر يبقى بلا حالة", () => {
    const q = [mark("s2", "PRESENT")];
    expect(overlayMarks(board, q, "c1", "2026-12-24").map((s) => s.attendanceStatus)).toEqual([null, "PRESENT"]);
    expect(overlayMarks(board, q, "c1", "2026-12-23")).toEqual(board);
    expect(overlayMarks(board, q, "c2", "2026-12-24")).toEqual(board);
  });

  it("المرفوض لقفل اليوم لا يظهر كأنّه حُفظ", () => {
    expect(overlayMarks(board, [mark("s2", "PRESENT", { locked: true })], "c1", "2026-12-24")).toEqual(board);
  });
});
