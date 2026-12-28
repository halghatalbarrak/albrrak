import { AttendanceStatus, CertificateTemplate, HasadResult, HasadType, MuddakirFaceState, type Prisma, type PrismaClient, type QuranDay, Role, StageKind } from "@prisma/client";
import { isDeepStrictEqual } from "node:util";

import { chartOrder, newestFirst } from "@/lib/date-order";
import { addDays, hijriMonthDays, hijriParts } from "@/lib/hijri-month";
import { makkahDayBounds, makkahDayDate } from "@/lib/makkah-day";
import { MARAQI_SURAH_ORDER } from "@/lib/maraqi-order";
import { liveMarks, type QuranDayType, reviewSliceForDay } from "@/lib/muddakir";
import { masteryLimits, quranDayPoints } from "@/lib/points";
import { prisma } from "@/lib/prisma";
import { changePct, GOALS, MIN_GROUP, perJuz, roundJuz, type DayReport, type Marks, type MonthGoals, type MonthReport, type ProgramReport, type ReportsList, type ReportView } from "@/lib/program-reports";
import { classCalendar } from "./class-days";
import { PRESENT_STATUSES } from "./dashboard";
import { readContact } from "./contact";
import { aerr, verr } from "./errors";
import { emitEvent } from "./events";
import { muddakirCaps, PLATFORM_MANAGE_ROLES } from "./muddakir-staff";
import { wardJuz } from "./muddakir-ward";
import { liveEntries } from "./points-ledger";
import { heardOf } from "./points-quran-day";
import { pointsValues } from "./points-values";
import { memorizedHizb } from "./quran-day-memorized";
import { quranDayRecords } from "./quran-day-record";
import { ayahOrdinal, SURAH_AYAH_COUNTS } from "./quran-ordinal";
import { withoutRefunded } from "./trip-refund";

// ═══════════════ تقرير اليوم القرآنيّ والتقرير الشهريّ (docs/PROGRAM_REPORTS.md) ═══════════════
// يُحسبان من البيانات عند كلّ فتحٍ للإدارة، فتقرير اليوم جاهزٌ فور إغلاقه. والنشر يحفظ الأرقام التي رآها
// المدير، وهي وحدها ما يراه غير الإدارة. المحفوظ في Setting بلا جدولٍ جديد، ولا اسم فيه ولا معرّف شخص.

type Tx = Prisma.TransactionClient;
type Actor = { id: string; roles: Role[] };
const PUBLISHED = "report.published:", GOALS_KEY = "report.goals";
const FACES_PER_JUZ = 20, LINES_PER_FACE = 15, TREND = 6, MONTHS_MAX = 60, GOAL_MAX = 1_000_000;
const KHATM: CertificateTemplate[] = [CertificateTemplate.KHATM, CertificateTemplate.MUDDAKIR_KHATM];
/** مراحل مراقي ومُدَّكِر، وإتمام القاعدة المدنيّة، وإتمام التثبيت. */
const STAGES: CertificateTemplate[] = [CertificateTemplate.MAIN_STAGE, CertificateTemplate.MUDDAKIR_STAGE, CertificateTemplate.QAIDAH, CertificateTemplate.MUDDAKIR_TATHBIT];
const READERS: Role[] = [Role.GUARDIAN, Role.STUDENT, Role.TEACHER];

const dval = (iso: string) => new Date(`${iso}T00:00:00Z`);
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
const kept = { deletedAt: null };
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// ── الشهر الهجريّ ──

export interface Month { id: string; from: string; to: string }
export function monthOf(day: string): Month {
  const days = hijriMonthDays(day), { month, year } = hijriParts(day);
  return { id: `${year}-${String(month).padStart(2, "0")}`, from: days[0]!, to: days.at(-1)! };
}
export const previous = (m: Month) => monthOf(addDays(m.from, -1));
const following = (m: Month) => monthOf(addDays(m.to, 1));
/** للأعمدة التي هي أيّام، وللأعمدة التي هي لحظات (من منتصف الليل بمكّة). */
const inDays = (from: Month, to = from) => ({ gte: dval(from.from), lte: dval(to.to) });
const inTime = (from: Month, to = from) => ({ gte: makkahDayBounds(from.from).start, lt: makkahDayBounds(to.to).end });

/** من شهر أوّل بيانٍ مسجّل إلى الشهر الجاري، الأحدث أوّلاً. */
async function monthsWithData(db: PrismaClient, now: Date): Promise<Month[]> {
  const today = makkahDayDate(now);
  const [a, s, q, f] = await Promise.all([
    db.attendance.aggregate({ _min: { date: true } }), db.dailySession.aggregate({ _min: { date: true } }),
    db.quranDay.aggregate({ _min: { openedAt: true } }), db.muddakirFace.aggregate({ _min: { firstMemorizedOn: true } }),
  ]);
  const firsts = [a._min.date, s._min.date, q._min.openedAt, f._min.firstMemorizedOn].filter((d) => d !== null).map(makkahDayDate).sort();
  const out: Month[] = [];
  if (!firsts.length) return out;
  for (let m = monthOf(today); m.to >= firsts[0]! && out.length < MONTHS_MAX; m = previous(m)) out.push(m);
  return out;
}

// ── اليوم القرآنيّ ──

interface Heard { juz: number; errors: number; codes: string[]; people: Set<string>; listeners: Set<string> }
/** ما سُمّع في أيّامٍ قرآنيّة. ما قُيّد في كشف النقاط يؤخذ منه كما قُيّد، وما قبله يُحسب بالقاعدة نفسها. */
async function heardIn(db: PrismaClient, dayIds: string[]): Promise<Map<string, Heard>> {
  const [rows, entries, values] = await Promise.all([
    db.quranDayEvent.findMany({ where: { dayId: { in: dayIds } }, orderBy: { seq: "asc" } }),
    liveEntries(db, { rule: "QURAN_DAY", ref: { in: dayIds } }), pointsValues(db),
  ]);
  const events = rows.map((e) => ({ ...e, type: e.type as QuranDayType }));
  const memorized = await memorizedHizb(db, [...new Set(events.map((e) => e.studentId))]);
  return new Map(dayIds.map((dayId) => {
    const today = events.filter((e) => e.dayId === dayId), marks = liveMarks(today);
    const out: Heard = { juz: 0, errors: 0, codes: [], people: new Set(marks.map((e) => e.studentId)), listeners: new Set(marks.map((e) => e.listenerUserId)) };
    for (const id of out.people) {
      const entry = entries.find((e) => e.ref === dayId && e.studentId === id);
      const facts = entry?.facts as { juz: number; errors: number } | undefined;
      const { juz, errors } = facts ?? heardOf(today.filter((e) => e.studentId === id), memorized, id);
      out.juz += juz; out.errors += errors;
      out.codes.push(entry?.code ?? quranDayPoints(juz, errors, values).code);
    }
    return [dayId, out];
  }));
}

/** حال كلّ حافظٍ في هذه الأيّام القرآنيّة. من لم يُسأل فيها لا يُذكر. */
export async function presenceIn(db: PrismaClient, dayIds: string[]) {
  const mine = { dayId: { in: dayIds } }, who = { select: { studentId: true } };
  const asked = await Promise.all([
    db.quranDayEvent.findMany({ where: mine, distinct: ["studentId"], ...who }), db.quranDayAttendance.findMany({ where: mine, ...who }),
    db.quranDayApology.findMany({ where: mine, ...who }), db.quranDaySuspension.findMany({ where: mine, ...who }),
  ]);
  const records = await quranDayRecords([...new Set(asked.flat().map((r) => r.studentId))], false, db);
  return [...records].flatMap(([studentId, r]) => r.days.filter((d) => dayIds.includes(d.dayId)).map((d) => ({ studentId, status: d.status, on: makkahDayDate(new Date(d.at)) })));
}

const marksOf = (heard: Heard[]): Marks => {
  const count = (c: string) => sum(heard.map((h) => h.codes.filter((x) => x === c).length));
  return { excellent: count("EXCELLENT"), pass: count("PASS"), fail: count("FAIL") };
};
const totalOf = (m: Marks) => m.excellent + m.pass + m.fail;

async function dayReport(db: PrismaClient, day: QuranDay): Promise<DayReport> {
  const before = day.makeup ? null : await db.quranDay.findFirst({ where: { makeup: false, closedAt: { not: null }, openedAt: { lt: day.openedAt } }, orderBy: { openedAt: "desc" } });
  const [heard, present] = await Promise.all([heardIn(db, [day.id, ...(before ? [before.id] : [])]), presenceIn(db, [day.id])]);
  const count = (x: string) => present.filter((p) => p.status === x).length;
  const h = heard.get(day.id)!, attended = count("ATTENDED"), marks = marksOf([h]), rated = totalOf(marks);
  const juz = roundJuz(h.juz);
  return {
    kind: "day", id: day.id, date: makkahDayDate(day.openedAt), makeup: day.makeup, juz,
    change: before ? roundJuz(juz - roundJuz(heard.get(before.id)!.juz)) : null,
    attendance: present.length ? { attended, apologised: count("APOLOGISED"), absent: count("ABSENT") } : null,
    mastery: rated >= MIN_GROUP ? { ...marks, short: attended - rated } : null,
    limits: masteryLimits(await pointsValues(db)),
    errorsPerJuz: perJuz(h.errors, h.juz, h.people.size),
    listeners: h.listeners.size, faces: Math.round(juz * FACES_PER_JUZ),
  };
}

// ── الشهر ──

/** سور المقطع وآياتها. يُكتب بترتيب الحفظ (الناس ← البقرة) أو بترتيب المصحف. */
export function* sectionAyahs(s: { hifzFromSurah: number; hifzFromAyah: number | null; hifzToSurah: number; hifzToAyah: number | null }): Generator<number> {
  const { hifzFromSurah: a, hifzToSurah: b } = s;
  const order = MARAQI_SURAH_ORDER, i = order.indexOf(a), j = order.indexOf(b);
  const surahs = a === 1 && b === 2 ? [1, 2] : i <= j ? order.slice(i, j + 1) : order.slice(j, i + 1).reverse();
  for (const surah of surahs) {
    const last = surah === b ? (s.hifzToAyah ?? 1) : SURAH_AYAH_COUNTS[surah]!;
    for (let ayah = surah === a ? (s.hifzFromAyah ?? 1) : 1; ayah <= last; ayah++) yield ayahOrdinal(surah, ayah);
  }
}

/** الأوجه الجديدة بيومها: آيات المقاطع المتقنة لأوّل مرّة بقدرها من وجهها، وأوجه الحفّاظ بتاريخ حفظها. وما حفظه في برنامجٍ لا يُعدّ له ثانيةً في غيره. */
export async function learnedFaces(db: PrismaClient, end: string, isClassDay: (d: Date) => boolean, ids?: string[]): Promise<{ studentId: string; on: string; faces: number }[]> {
  const only = ids && { studentId: { in: ids } };
  const [sessions, pages, faces] = await Promise.all([
    db.dailySession.findMany({
      where: { ...only, student: kept, hifzMastered: true, hifzFromSurah: { not: null }, hifzToSurah: { not: null }, date: { lte: dval(end) } }, orderBy: { date: "asc" },
      select: { studentId: true, date: true, hifzFromSurah: true, hifzFromAyah: true, hifzToSurah: true, hifzToAyah: true },
    }),
    db.mushafFace.findMany(),
    db.muddakirFace.findMany({ where: { ...only, state: { not: MuddakirFaceState.NEW }, firstMemorizedOn: { lte: dval(end) } }, select: { studentId: true, page: true, firstMemorizedOn: true } }),
  ]);
  const weight = new Float64Array(6237), ofPage = new Map<number, number[]>();
  for (const p of pages) {
    const [x, y] = [ayahOrdinal(p.fromSurah, p.fromAyah), ayahOrdinal(p.toSurah, p.toAyah)];
    ofPage.set(p.page, Array.from({ length: y - x + 1 }, (_, k) => x + k));
    weight.fill(1 / (y - x + 1), x, y + 1);
  }
  const gone = new Set((await db.student.findMany({ where: { id: { in: [...new Set(faces.map((f) => f.studentId))] }, deletedAt: { not: null } }, select: { id: true } })).map((s) => s.id));
  const out: { studentId: string; on: string; faces: number }[] = [];
  const known = new Map<string, Uint8Array>();
  const learned = [
    ...sessions.map((x) => ({ studentId: x.studentId, on: x.date, counts: isClassDay(x.date), ayahs: () => sectionAyahs({ ...x, hifzFromSurah: x.hifzFromSurah!, hifzToSurah: x.hifzToSurah! }) as Iterable<number> })),
    ...faces.filter((f) => !gone.has(f.studentId)).map((f) => ({ studentId: f.studentId, on: f.firstMemorizedOn!, counts: true, ayahs: (): Iterable<number> => ofPage.get(f.page) ?? [] })),
  ];
  for (const x of chartOrder(learned, (l) => l.on)) {
    const seen = known.get(x.studentId) ?? new Uint8Array(6237);
    known.set(x.studentId, seen);
    let n = 0;
    for (const at of x.ayahs()) if (!seen[at]) { seen[at] = 1; n += weight[at]!; }
    if (n && x.counts) out.push({ studentId: x.studentId, on: isoOf(x.on), faces: n });
  }
  return out;
}
/** مجموعها في كلّ شهر. */
async function newFacesBy(db: PrismaClient, months: Month[], isClassDay: (d: Date) => boolean): Promise<Map<string, number>> {
  const learned = await learnedFaces(db, months.map((m) => m.to).sort().at(-1)!, isClassDay);
  return new Map(months.map((m) => [m.id, Math.round(sum(learned.filter((x) => m.from <= x.on && x.on <= m.to).map((x) => x.faces)))]));
}

/** كلّ جلسة حصادِ حزبٍ انتهت بنتيجة. ما سبق أنواع الحصاد يُعرف من مرحلته. */
async function hizbExams(db: PrismaClient, m: Month): Promise<Marks> {
  const rows = await db.hasad.findMany({ where: { student: kept, conductedAt: inTime(m), result: { not: null }, OR: [{ kind: HasadType.HIZB }, { kind: null }] }, select: { kind: true, stageId: true, result: true } });
  const old = rows.filter((r) => !r.kind).map((r) => r.stageId);
  const hizbs = new Set(old.length ? (await db.stage.findMany({ where: { id: { in: old }, kind: StageKind.SUB_STAGE }, select: { id: true } })).map((s) => s.id) : []);
  const count = (x: HasadResult) => rows.filter((r) => (r.kind || hizbs.has(r.stageId)) && r.result === x).length;
  return { excellent: count(HasadResult.EXCELLENT), pass: count(HasadResult.PASS), fail: count(HasadResult.FAIL) };
}

/** أيّام الشهر القرآنيّة المغلقة، ومنها التعويضيّة، وما سُمّع فيها. */
async function quranDaysIn(db: PrismaClient, m: Month) {
  const ids = (await db.quranDay.findMany({ where: { openedAt: inTime(m), closedAt: { not: null } }, select: { id: true } })).map((d) => d.id);
  return { ids, heard: [...(await heardIn(db, ids)).values()] };
}

/** آخر برنامج حصادٍ نُشر تقريره، بأرقامه المنشورة. */
export async function lastPublishedDay(db: PrismaClient): Promise<DayReport | null> {
  const rows = await db.setting.findMany({ where: { programId: null, key: { startsWith: `${PUBLISHED}day:` } }, select: { value: true } });
  return newestFirst(rows.map((r) => r.value as unknown as DayReport), (r) => r.date)[0] ?? null;
}

/** نتائج الاختبارات في البرامج كلّها: حصاد الأحزاب، وتقييم كلّ حافظٍ في كلّ يومٍ قرآنيّ. */
async function results(db: PrismaClient, m: Month, heard: Heard[]): Promise<Marks> {
  const a = await hizbExams(db, m), b = marksOf(heard);
  return { excellent: a.excellent + b.excellent, pass: a.pass + b.pass, fail: a.fail + b.fail };
}

/**
 * ما راجعه حفّاظ مُدَّكِر بالأوجه في كلّ يوم: شريحة المراجعة لمن أتمّها، وورد التثبيت والورد الدائم لمن ختم.
 * الشريحة لا تُحفظ مع يومها، فتُحسب كما تحسبها نقاطه (points-daily.ts).
 */
async function hafizReviews(db: PrismaClient, m: Month, now: Date): Promise<{ studentId: string; on: string; faces: number }[]> {
  const dayDate = inDays(m);
  const [days, wards] = await Promise.all([
    db.muddakirDay.findMany({ where: { dayDate, reviewDone: true }, select: { studentId: true, dayDate: true } }),
    db.muddakirEvent.findMany({ where: { dayDate, type: "WARD_COMPLETE" }, distinct: ["studentId"], select: { studentId: true } }),
  ]);
  const ids = (await db.student.findMany({ where: { id: { in: [...days, ...wards].map((x) => x.studentId) }, ...kept }, select: { id: true } })).map((s) => s.id);
  const [faces, profiles] = await Promise.all([
    db.muddakirFace.findMany({ where: { studentId: { in: ids }, state: MuddakirFaceState.IN_REVIEW }, select: { studentId: true, page: true, reviewEnteredOn: true } }),
    db.muddakirProfile.findMany({ where: { studentId: { in: ids } }, select: { studentId: true, reviewCycleDays: true } }),
  ]);
  const cycle = new Map(profiles.map((p) => [p.studentId, Math.max(1, p.reviewCycleDays)]));
  const out = days.filter((d) => ids.includes(d.studentId)).map((d) => {
    const on = isoOf(d.dayDate), due = faces.filter((f) => f.studentId === d.studentId && (!f.reviewEnteredOn || isoOf(f.reviewEnteredOn) < on));
    return { studentId: d.studentId, on, faces: reviewSliceForDay(due, cycle.get(d.studentId) ?? 7, on).length };
  });
  for (const studentId of new Set(wards.map((w) => w.studentId))) {
    if (!ids.includes(studentId)) continue;
    for (const [on, juz] of await wardJuz(db, studentId, now)) if (m.from <= on && on <= m.to) out.push({ studentId, on, faces: juz * FACES_PER_JUZ });
  }
  return out;
}

/** حال كلّ شخصٍ في كلّ يومٍ كان مطلوباً فيه: 2 حاضر، 1 غائب، 0 معذور لا له ولا عليه. */
export async function attendanceMarks(db: PrismaClient, dates: Prisma.DateTimeFilter, quranDayIds: string[], ids?: string[]): Promise<DayMark[]> {
  const [attendance, present] = await Promise.all([db.attendance.findMany({ where: { ...(ids && { studentId: { in: ids } }), student: kept, date: dates }, select: { studentId: true, date: true, status: true } }), presenceIn(db, quranDayIds)]);
  return onePerDay([
    ...attendance.map((a) => ({ studentId: a.studentId, on: isoOf(a.date), value: PRESENT_STATUSES.includes(a.status) ? 2 : EXCUSED.includes(a.status) ? 0 : 1 })),
    ...present.filter((p) => !ids || ids.includes(p.studentId)).map((p) => ({ studentId: p.studentId, on: p.on, value: p.status === "ATTENDED" ? 2 : p.status === "APOLOGISED" ? 0 : 1 })),
  ]);
}

const EXCUSED: AttendanceStatus[] = [AttendanceStatus.ABSENT_EXCUSED, AttendanceStatus.PRE_EXCUSED];
interface DayMark { studentId: string; on: string; value: number }
/** لكلّ شخصٍ في كلّ يومٍ قيمةٌ واحدة هي الأكبر، فلا يُعدّ مرّتين إن سُجّل في برنامجين. */
function onePerDay(rows: { studentId: string; on: string; value: number }[]): DayMark[] {
  const best = new Map<string, DayMark>();
  for (const x of rows) { const key = `${x.studentId} ${x.on}`; best.set(key, { ...x, value: Math.max(best.get(key)?.value ?? 0, x.value) }); }
  return [...best.values()];
}

/** من كان أوّل قيدٍ له في المنصّة في هذا الشهر. */
async function newStudents(db: PrismaClient, m: Month): Promise<number> {
  const rows = await db.enrollment.groupBy({ by: ["studentId"], where: { student: kept }, _min: { startedAt: true } });
  const { gte, lt } = inTime(m);
  return rows.filter((r) => r._min.startedAt! >= gte && r._min.startedAt! < lt).length;
}

async function monthReport(db: PrismaClient, m: Month, months: Month[], now: Date): Promise<MonthReport> {
  const today = makkahDayDate(now), complete = m.to < today, next = following(m);
  const trend = months.filter((x) => x.from <= m.from).slice(0, TREND).reverse();
  const calendar = await classCalendar(db, now), dates = calendar.dates(inDays(m)), at = inTime(m);
  const goals = (await readGoals(db))[next.id], wanted = goals ? GOALS.filter((k) => goals[k]) : [];
  const [faces, people, reviews, hafizReview, certificates, delivered, quran] = await Promise.all([
    newFacesBy(db, [...trend, ...(wanted.includes("faces") ? [next] : [])], calendar.isClassDay),
    db.enrollment.findMany({ where: { student: kept, startedAt: { lt: at.lt }, OR: [{ endedAt: null }, { endedAt: { gte: at.gte } }] }, distinct: ["studentId"], select: { studentId: true } }),
    db.dailySession.findMany({ where: { student: kept, date: dates, murajaahCount: { not: null } }, select: { studentId: true, date: true, murajaahCount: true } }),
    hafizReviews(db, m, now),
    db.certificate.findMany({ where: { issuedAt: at, revokedAt: null, student: kept }, select: { studentId: true, template: true, stageId: true } }),
    db.purchase.findMany({ where: { deliveredAt: at }, select: { id: true } }).then((rows) => withoutRefunded(db, rows)),
    quranDaysIn(db, m),
  ]);
  const [exams, marks] = await Promise.all([results(db, m, quran.heard), attendanceMarks(db, dates, quran.ids)]);
  /** من نال إحدى هذه الشهادات، وكلّ إتمامٍ مرّة. */
  const earned = (kinds: CertificateTemplate[], key: (c: (typeof certificates)[number]) => string) => new Set(certificates.filter((c) => kinds.includes(c.template)).map(key)).size;
  const tracks = await db.trackAssignment.findMany({ where: { studentId: { in: [...new Set(reviews.map((r) => r.studentId))] } }, orderBy: { startedAt: "desc" }, select: { studentId: true, startedAt: true, track: { select: { linesPerDay: true } } } });
  /** مقطع الطالب بالأوجه يومئذٍ. وما سُجّل مساره بعده فأوّل مساراته. */
  const unit = (id: string, day: Date) => { const mine = tracks.filter((t) => t.studentId === id); return ((mine.find((t) => makkahDayDate(t.startedAt) <= isoOf(day)) ?? mine.at(-1))?.track.linesPerDay ?? 0) / LINES_PER_FACE; };
  const came = marks.filter((x) => x.value === 2).length, due = marks.filter((x) => x.value > 0).length;
  const reviewed = onePerDay([...reviews.map((x) => ({ studentId: x.studentId, on: isoOf(x.date), value: x.murajaahCount! * unit(x.studentId, x.date) })), ...hafizReview.map((x) => ({ ...x, value: x.faces }))]).map((x) => x.value);
  const newFaces = faces.get(m.id)!, before = trend.at(-2);
  const started = next.from <= today;
  const done = { faces: async () => faces.get(next.id)!, exams: async () => totalOf(await results(db, next, (await quranDaysIn(db, next)).heard)), students: () => newStudents(db, next) };
  return {
    kind: "month", id: m.id, date: m.from, until: complete ? null : today,
    newFaces: newFaces || marks.length || reviewed.length ? newFaces : null,
    change: complete && before ? changePct(newFaces, faces.get(before.id)!) : null, // شهرٌ لم يكتمل لا يُقارن بكامل
    beneficiaries: people.length || null,
    reviewFaces: reviewed.length ? Math.round(sum(reviewed)) : null,
    attendance: due ? Math.round((came / due) * 100) : null,
    trend: trend.map((x) => ({ date: x.from, faces: faces.get(x.id)! })),
    khatm: earned(KHATM, (c) => c.studentId), stages: earned(STAGES, (c) => `${c.studentId} ${c.template} ${c.stageId}`), gifts: delivered.length,
    juz: quran.ids.length ? roundJuz(sum(quran.heard.map((h) => h.juz))) : null,
    exams: totalOf(exams) >= MIN_GROUP ? exams : null,
    limits: masteryLimits(await pointsValues(db)),
    goals: wanted.length ? { date: next.from, until: started ? (today < next.to ? today : next.to) : null, rows: await Promise.all(wanted.map(async (key) => ({ key, target: goals![key]!, done: started ? await done[key]() : 0 }))) } : null,
  };
}

// ── النشر والأهداف ──

const readGoals = async (db: PrismaClient | Tx) => ((await db.setting.findFirst({ where: { programId: null, key: GOALS_KEY } }))?.value ?? {}) as Record<string, MonthGoals>;
const keyOf = (kind: string, id: string) => `${PUBLISHED}${kind}:${id}`;

/** الأعمدة الفارغة لا يحرسها الفهرس الفريد، فالكتابة في قفلٍ واحد. */
async function save(tx: Tx, key: string, value: Prisma.InputJsonValue): Promise<void> {
  const row = await tx.setting.findFirst({ where: { programId: null, key }, select: { id: true } });
  if (row) await tx.setting.update({ where: { id: row.id }, data: { value } });
  else await tx.setting.create({ data: { key, value } });
}
const locked = <T>(db: PrismaClient, run: (tx: Tx) => Promise<T>) => db.$transaction(async (tx) => { await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('program-reports'))`; return run(tx); });

/** الإدارة: الشهريّ لإدارة المنصّة، واليوم القرآنيّ لها ولمدير مُدَّكِر. وغيرهم يقرأ المنشور. */
async function access(actor: Actor, db: PrismaClient) {
  const month = actor.roles.some((r) => PLATFORM_MANAGE_ROLES.includes(r)), day = month || (await muddakirCaps(db, actor)).manage;
  const reads = day || actor.roles.some((r) => READERS.includes(r)) || !!(await db.student.findFirst({ where: { userId: actor.id, ...kept }, select: { id: true } }));
  if (!reads) throw aerr("notAuthorized");
  return { day, month };
}

export async function listReports(actor: Actor, db: PrismaClient = prisma, now: Date = new Date()): Promise<ReportsList> {
  const manage = await access(actor, db), today = makkahDayDate(now);
  const shared = (await db.setting.findMany({ where: { programId: null, key: { startsWith: PUBLISHED } } })).map((r) => r.value as unknown as ProgramReport);
  const has = (id: string) => shared.some((r) => r.id === id);
  const days = manage.day
    ? (await db.quranDay.findMany({ where: { closedAt: { not: null } } })).map((d) => ({ id: d.id, date: makkahDayDate(d.openedAt), makeup: d.makeup, published: has(d.id) }))
    : shared.flatMap((r) => (r.kind === "day" ? [{ id: r.id, date: r.date, makeup: r.makeup, published: true }] : []));
  const months = manage.month
    ? (await monthsWithData(db, now)).map((m) => ({ id: m.id, date: m.from, complete: m.to < today, published: has(m.id) }))
    : shared.flatMap((r) => (r.kind === "month" ? [{ id: r.id, date: r.date, complete: true, published: true }] : []));
  return { manage, days: newestFirst(days, (d) => d.date), months: newestFirst(months, (m) => m.date) };
}

async function build(db: PrismaClient, kind: unknown, id: string, now: Date): Promise<ProgramReport> {
  if (kind === "day") {
    const day = await db.quranDay.findFirst({ where: { id, closedAt: { not: null } } });
    if (day) return dayReport(db, day);
  } else if (kind === "month") {
    const months = await monthsWithData(db, now), m = months.find((x) => x.id === id);
    if (m) return monthReport(db, m, months, now);
  }
  throw verr("reportNotFound");
}

export async function readReport(actor: Actor, kind: unknown, id: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<ReportView> {
  const manage = await access(actor, db);
  if (kind !== "day" && kind !== "month") throw verr("reportNotFound");
  const saved = (await db.setting.findFirst({ where: { programId: null, key: keyOf(kind, id) } }))?.value as unknown as ProgramReport | undefined;
  const contact = kind === "day" ? await readContact(db) : null;
  const limits = saved?.limits ?? masteryLimits(await pointsValues(db));
  if (!manage[kind]) {
    if (!saved) throw verr("reportNotFound");
    return { report: saved, limits, published: true, changed: false, goals: null, contact };
  }
  const report = await build(db, kind, id, now);
  const goals = report.kind === "month" ? (await readGoals(db))[following(monthOf(report.date)).id] ?? {} : null;
  return { report, limits: report.limits!, published: !!saved, changed: !!saved && !isDeepStrictEqual(JSON.parse(JSON.stringify(report)), { ...saved, limits }), goals, contact };
}

const log = (tx: Tx, actor: Actor, key: string, value: Prisma.InputJsonValue) => emitEvent(tx, { type: "SETTING_CHANGED", subjectType: "Report", subjectId: key, actorId: actor.id, payload: { key, value } });

/** ينشر أرقام التقرير كما هي الآن، أو يلغي نشره. الشهر بعد انتهائه. */
export async function publishReport(actor: Actor, kind: unknown, id: string, publish: boolean, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  const manage = await access(actor, db);
  if (kind !== "day" && kind !== "month") throw verr("reportNotFound");
  if (!manage[kind]) throw aerr("notAuthorized");
  const report = publish ? await build(db, kind, id, now) : null, key = keyOf(kind, id);
  if (report?.kind === "month" && report.until) throw verr("reportMonthOpen");
  await locked(db, async (tx) => {
    if (report) await save(tx, key, report as unknown as Prisma.InputJsonValue);
    else await tx.setting.deleteMany({ where: { programId: null, key } });
    await log(tx, actor, key, { published: publish });
  });
}

/** أهداف الشهر الذي يلي شهر التقرير. الفارغ أو الصفر: بلا هدف. */
export async function setGoals(actor: Actor, id: string, raw: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  if (!(await access(actor, db)).month) throw aerr("notAuthorized");
  const m = (await monthsWithData(db, now)).find((x) => x.id === id);
  if (!m) throw verr("reportNotFound");
  const goals: MonthGoals = {};
  for (const k of GOALS) {
    const n = (raw as Record<string, unknown> | null)?.[k] ?? 0;
    if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > GOAL_MAX) throw verr("fieldRequiredOrInvalid");
    if (n) goals[k] = n as number;
  }
  const next = following(m).id;
  await locked(db, async (tx) => {
    await save(tx, GOALS_KEY, { ...(await readGoals(tx)), [next]: goals } as Prisma.InputJsonValue);
    await log(tx, actor, GOALS_KEY, { [next]: goals } as Prisma.InputJsonValue);
  });
}
