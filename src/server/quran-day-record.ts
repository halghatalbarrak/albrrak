import type { PrismaClient } from "@prisma/client";

import { DELETED_PERSON } from "@/lib/deleted-person";
import { prisma } from "@/lib/prisma";
import { foldHizb, type HizbStatus, liveMarks, type QuranDayType } from "@/lib/muddakir";

// سجلّ الأيّام القرآنيّة لكلّ حافظ: قراءةٌ من الضغطات والاعتذارات والإيقافات القائمة، بلا جدولٍ ولا نسخة.

export type DayPresence = "ATTENDED" | "APOLOGISED" | "ABSENT";
export interface RecordDay {
  dayId: string; at: string; makeup: boolean; status: DayPresence;
  hizbs: { hizb: number; errors: number; doubts: number; status: HizbStatus; listeners: string[] }[];
  /** النصوص null لغير إدارة المنصّة. */
  apologies: { id: string; status: string; reason: string | null; by: string | null; at: string | null }[];
  suspension: { decision: string | null; hasExcuse: boolean; excuse: string | null; by: string | null; at: string | null; reason: string | null; makeupDate: string | null } | null;
}
export interface RecordSummary { attended: number; apologised: number; absent: number; suspended: number }
export interface QuranDayRecord { summary: RecordSummary; days: RecordDay[] }

/** سجلّات هؤلاء، الأحدث أوّلاً. اليوم الذي لم يُسأل فيه الحافظ لا يُذكر. `admin`: تُضمّ نصوص الأعذار. */
export async function quranDayRecords(studentIds: string[], admin: boolean, db: PrismaClient = prisma): Promise<Map<string, QuranDayRecord>> {
  const mine = { studentId: { in: studentIds } };
  const [days, events, apologies, suspensions, came] = await Promise.all([
    db.quranDay.findMany({ orderBy: { openedAt: "desc" } }),
    db.quranDayEvent.findMany({ where: mine, orderBy: { seq: "asc" } }),
    db.quranDayApology.findMany({ where: { ...mine, dayId: { not: null } }, orderBy: { submittedAt: "desc" } }),
    db.quranDaySuspension.findMany({ where: mine }),
    db.quranDayAttendance.findMany({ where: { ...mine, status: { in: ["PRESENT", "LEFT"] } } }),
  ]);
  const people = [...events.map((e) => e.listenerUserId), ...[...apologies, ...suspensions].flatMap((x) => (x.decidedBy ? [x.decidedBy] : []))];
  const nameOf = new Map((await db.user.findMany({ where: { id: { in: [...new Set(people)] } }, select: { id: true, nameAsInId: true } })).map((u) => [u.id, u.nameAsInId]));
  const by = (id: string | null) => (id && nameOf.get(id)) || null;

  return new Map(studentIds.map((id) => {
    const list = days.flatMap((day): RecordDay[] => {
      const of = <T extends { studentId: string; dayId: string | null }>(rows: T[]) => rows.filter((r) => r.studentId === id && r.dayId === day.id);
      const marks = of(events).map((e) => ({ ...e, type: e.type as QuranDayType }));
      const live = liveMarks(marks), asked = of(apologies), stop = of(suspensions)[0];
      const status: DayPresence | null = live.length || of(came).length ? "ATTENDED" : asked.some((a) => a.status === "ACCEPTED") ? "APOLOGISED" : stop ? "ABSENT" : null;
      if (!status) return [];
      return [{
        dayId: day.id, at: day.openedAt.toISOString(), makeup: day.makeup, status,
        hizbs: [...new Set(live.map((e) => e.hizb))].sort((a, b) => a - b).map((hizb) => {
          const s = foldHizb(marks.filter((e) => e.hizb === hizb));
          return { hizb, errors: s.errors, doubts: s.doubts, status: s.status, listeners: [...new Set(live.filter((e) => e.hizb === hizb).map((e) => by(e.listenerUserId) ?? DELETED_PERSON))] };
        }),
        apologies: asked.map((a) => ({ id: a.id, status: a.status, reason: admin ? a.reason : null, by: by(a.decidedBy), at: a.decidedAt?.toISOString() ?? null })),
        suspension: stop ? {
          decision: stop.decision, hasExcuse: !!stop.excuseAt, excuse: admin ? stop.excuse : null, by: stop.decision === "ATTENDED" ? null : by(stop.decidedBy),
          at: stop.decidedAt?.toISOString() ?? null, reason: stop.reason, makeupDate: stop.makeupDate?.toISOString().slice(0, 10) ?? null,
        } : null,
      }];
    });
    const count = (s: DayPresence) => list.filter((d) => d.status === s).length;
    return [id, {
      days: list,
      // ما رُفع لأنّ تسميعه وصل متأخّراً ليس إيقافاً يُعدّ عليه.
      summary: { attended: count("ATTENDED"), apologised: count("APOLOGISED"), absent: count("ABSENT"), suspended: list.filter((d) => d.suspension && d.suspension.decision !== "ATTENDED").length },
    }];
  }));
}
