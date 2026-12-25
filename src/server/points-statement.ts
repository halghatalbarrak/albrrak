import { AutoEventType, HasadCaseStatus, HasadType, PointGrantSource, ProgramKey, type PrismaClient } from "@prisma/client";

import { newestFirst } from "@/lib/date-order";
import { makkahDayDate } from "@/lib/makkah-day";
import type { Facts, PointGroup, PointsValues } from "@/lib/points";
import { prisma } from "@/lib/prisma";
import { idsIn } from "./admin-modes";
import { aerr } from "./errors";
import { assertGuardianOwnsStudent } from "./guardian-summary";
import { HASAD_PENALTY_ITEM_ID } from "./hasad-cases";
import { MUDDAKIR_AUTO_EVENTS } from "./muddakir-config";
import { isoOf } from "./muddakir-day";
import { currentWeekStart } from "./muddakir-supervisor";
import { dailyLedger } from "./points-daily";
import { pointsValues } from "./points-values";
import { TRIP_REFUND_ITEM_ID } from "./trip-refund";

// «كشف نقاطي»: الرصيد وكلّ حركةٍ بسببها، وما لم يُؤخذ ولماذا. قراءةٌ فقط، لصاحبه ولوليّه المرتبط به.
// السبب من سجلّه (PointEntry، AutoGrant، ملاحظة الحركة)، وما لا سجلّ له «غير مسجَّل».

const DAYS_PER_PAGE = 30;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const BAYDAR: Record<string, "BOUGHT" | "HELD" | "TRIP_BACK"> = { "system-market-purchase": "BOUGHT", "system-market-hold": "HELD", [TRIP_REFUND_ITEM_ID]: "TRIP_BACK" };
/** أحداثٌ حلّت محلّها نقاط الحصاد ومُدَّكِر، فلا تُمنح. */
export const RETIRED_EVENTS: readonly AutoEventType[] = [...MUDDAKIR_AUTO_EVENTS, AutoEventType.HIZB_EXAM_PASS, AutoEventType.DAILY_HARVEST, AutoEventType.PROMOTION];

export interface StatementRow {
  id: string; day: string;
  /** البند: مفتاح ترجمة `rule`، أو اسمٌ من البيانات `item`. */
  rule: string | null; item: string | null;
  amount: number;
  /** MOVED: دخل الرصيد أو خرج منه · NONE: لم يأخذ · PENDING: بانتظار التأكيد، و`amount` ما سيكون. */
  state: "MOVED" | "NONE" | "PENDING";
  /** مفتاح السبب. UNKNOWN: غير مسجَّل. */
  code: string; facts: Facts;
  /** نصٌّ من البيانات: ملاحظة المانح أو اسم الثمرة. */
  text: string | null;
  by: string | null;
  /** أُلغيت بعد ذلك بحركةٍ مقابلة. */
  cancelled: boolean;
}
export interface PointsStatement {
  name: string; balance: number; earned: number; deducted: number; spent: number;
  days: { day: string; rows: StatementRow[] }[];
  /** لليوم الأقدم في الصفحة إن بقي أقدم منه. */
  before: string | null;
  earn: { groups: PointGroup[]; values: PointsValues; items: { name: string; value: number }[]; listener: boolean };
  streak: { now: number; goal: number } | null;
}

/** كشفه هو، أو كشف ابنه. الحافظ لا يُعرض كشفه لوليّه، كرحلته. */
export async function pointsStatement(viewerId: string, childId: string | null, before: string | null = null, db: PrismaClient = prisma, now: Date = new Date()): Promise<PointsStatement> {
  let studentId = childId;
  if (childId) {
    await assertGuardianOwnsStudent(viewerId, childId, db).catch(() => { throw aerr("notAuthorized"); });
    if ((await idsIn("muddakir", [childId], db)).has(childId)) throw aerr("notAuthorized");
  } else studentId = (await db.student.findFirst({ where: { userId: viewerId, deletedAt: null }, select: { id: true } }))?.id ?? null;
  if (!studentId) throw aerr("notAuthorized");

  const mine = { studentId };
  const [student, txns, entries, grants, waiting, v, enrollments] = await Promise.all([
    db.student.findUniqueOrThrow({ where: { id: studentId }, select: { userId: true, user: { select: { nameAsInId: true } } } }),
    db.pointTransaction.findMany({ where: mine }), db.pointEntry.findMany({ where: mine }), db.autoGrant.findMany({ where: mine }),
    db.hasadCase.findMany({ where: { ...mine, kind: HasadType.STAGE, status: HasadCaseStatus.AWAITING_APPROVAL } }), pointsValues(db),
    db.enrollment.findMany({ where: { ...mine, endedAt: null }, select: { program: { select: { key: true } } } }),
  ]);
  const programs = new Set(enrollments.flatMap((e) => (e.program ? [e.program.key] : [])));
  const hafiz = programs.has(ProgramKey.MUDDAKIR);
  const [items, people, listener, circleItems, ledger, stages, rules] = await Promise.all([
    db.pointItem.findMany({ where: { id: { in: [...new Set(txns.map((x) => x.pointItemId))] } }, select: { id: true, nameAr: true } }),
    db.user.findMany({ where: { id: { in: [...new Set(txns.flatMap((x) => (x.grantSource !== PointGrantSource.AUTO && x.grantedByUserId ? [x.grantedByUserId] : [])))] } }, select: { id: true, nameAsInId: true } }),
    db.muddakirListener.findFirst({ where: { userId: student.userId, stoppedAt: null }, select: { id: true } }),
    programs.size > (hafiz ? 1 : 0) ? db.pointItem.findMany({ where: { active: true, deletedAt: null, id: { not: { startsWith: "system-" } } }, orderBy: [{ value: "desc" }, { createdAt: "asc" }], select: { id: true, nameAr: true, value: true, grantSource: true } }) : [],
    hafiz ? dailyLedger(db, studentId, now) : null,
    db.stage.findMany({ where: { id: { in: waiting.map((c) => c.refId) } }, select: { id: true, nameAr: true } }),
    db.autoGrantRule.findMany({ select: { pointItemId: true, eventType: true } }),
  ]);
  const itemName = new Map(items.map((i) => [i.id, i.nameAr])), personName = new Map(people.map((p) => [p.id, p.nameAsInId]));
  const entryOf = new Map(entries.flatMap((e) => (e.transactionId ? [[e.transactionId, e] as const] : [])));
  const undoOf = new Map(entries.flatMap((e) => (e.reversalId ? [[e.reversalId, e] as const] : [])));
  const grantOf = new Map(grants.map((g) => [g.pointTransactionId, g]));

  const totals = { earned: 0, deducted: 0, spent: 0 };
  const rows: StatementRow[] = txns.map((x): StatementRow => {
    const entry = entryOf.get(x.id), undo = undoOf.get(x.id), grant = grantOf.get(x.id), shop = BAYDAR[x.pointItemId];
    const reversal = !!undo || (!grant && x.grantSource === PointGrantSource.AUTO && /^عكس (تلقائيّ|تأكيد)/.test(x.note ?? ""));
    if (shop) totals.spent -= x.amount;
    else if (reversal ? x.amount < 0 : x.amount > 0) totals.earned += x.amount;
    else totals.deducted -= x.amount;
    const base = { id: x.id, day: makkahDayDate(x.createdAt), rule: null, item: itemName.get(x.pointItemId) ?? null, amount: x.amount, state: "MOVED" as const, facts: {}, text: null, by: null, cancelled: false };
    if (entry) return { ...base, day: isoOf(entry.day), rule: entry.rule, item: null, code: `${entry.rule}_${entry.code}`, facts: entry.facts as Facts, cancelled: !!entry.reversedAt };
    if (undo) return { ...base, rule: undo.rule, item: null, code: x.amount > 0 ? "GIVEN_BACK" : "TAKEN_BACK" };
    if (shop) {
      const joined = !!x.note?.startsWith("تسجيل في حدث");
      const back = shop !== "BOUGHT" && x.amount > 0;
      return { ...base, item: null, rule: "BAYDAR", code: joined ? "JOINED" : back && shop === "HELD" ? "HELD_BACK" : shop, text: back || joined ? null : x.note?.replace(/^(جَنْي|حجز): /, "") ?? null };
    }
    if (x.pointItemId === HASAD_PENALTY_ITEM_ID) return { ...base, item: null, rule: "HASAD", code: "HASAD_THIRD" };
    if (reversal) return { ...base, code: "DAY_CHANGED" };
    if (grant && grant.eventType !== AutoEventType.MANUAL_GRANT) {
      return { ...base, day: ISO_DAY.test(grant.sourceRef) ? grant.sourceRef : base.day, code: `EV_${grant.eventType}`, cancelled: !!grant.reversedAt };
    }
    const by = x.grantedByUserId ? personName.get(x.grantedByUserId) ?? null : null;
    return x.note || by ? { ...base, code: by ? "GIVEN_BY" : "NOTE", by, text: x.note } : { ...base, code: "UNKNOWN" };
  });

  // ما لم يأخذه، وما خُصم منه ولم يكن في رصيده شيء.
  for (const e of entries) {
    if (e.transactionId || e.reversedAt) continue;
    rows.push({ id: e.id, day: isoOf(e.day), rule: e.rule, item: null, amount: 0, state: "NONE", code: `${e.rule}_${e.code}`, facts: e.facts as Facts, text: null, by: null, cancelled: false });
  }
  if (ledger) {
    const live = new Set(entries.filter((e) => !e.reversedAt).map((e) => `${e.rule}:${e.ref}`));
    const week = await currentWeekStart(db, now);
    for (const e of ledger.wanted) {
      if (live.has(`${e.rule}:${e.ref}`)) continue;
      const waits = e.day >= week || ledger.confirmed(e.day);
      if (!waits && e.amount < 0) continue; // لم يُؤكَّد أسبوعه: لا كسب ولا خصم
      rows.push({
        id: `${e.rule}:${e.ref}`, day: e.day, rule: e.rule, item: null, amount: waits ? e.amount : 0, state: waits && e.amount ? "PENDING" : "NONE",
        code: waits || !e.amount ? `${e.rule}_${e.code}` : "NOT_CONFIRMED", facts: e.facts ?? {}, text: null, by: null, cancelled: false,
      });
    }
  }
  for (const c of waiting) {
    rows.push({ id: c.id, day: makkahDayDate(c.dueAt), rule: "HASAD", item: null, amount: 0, state: "PENDING", code: "HASAD_WAITING", facts: { label: stages.find((s) => s.id === c.refId)?.nameAr ?? "" }, text: null, by: null, cancelled: false });
  }

  const all = [...new Set(newestFirst(rows, (r) => r.day).map((r) => r.day))];
  const from = before ? all.findIndex((d) => d < before) : 0;
  const shown = from < 0 ? [] : all.slice(from, from + DAYS_PER_PAGE);
  const retired = new Set(rules.filter((r) => RETIRED_EVENTS.includes(r.eventType)).map((r) => r.pointItemId));
  return {
    name: student.user.nameAsInId, balance: totals.earned - totals.deducted - totals.spent, ...totals,
    days: shown.map((day) => ({ day, rows: rows.filter((r) => r.day === day) })),
    before: from >= 0 && all.length > from + shown.length ? shown.at(-1)! : null,
    earn: {
      groups: [...(hafiz ? (["daily", "quran"] as const) : []), ...(programs.has(ProgramKey.MARAQI) ? (["hasad"] as const) : [])], values: v,
      items: circleItems.filter((i) => !(i.grantSource === PointGrantSource.AUTO && retired.has(i.id))).map((i) => ({ name: i.nameAr, value: i.value })), listener: !!listener,
    },
    streak: ledger && { now: ledger.streak, goal: v.streakDays },
  };
}

