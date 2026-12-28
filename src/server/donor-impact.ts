import { CertificateTemplate, MuddakirFaceState, type PrismaClient } from "@prisma/client";

import { chartOrder } from "@/lib/date-order";
import { PERIODS, READINGS, type DonorImpact, type Harvest, type Impact, type Period, type Reading } from "@/lib/donor-impact";
import { addDays, hijriParts } from "@/lib/hijri-month";
import { makkahDayDate } from "@/lib/makkah-day";
import { maraqiKey, maraqiKeySpan } from "@/lib/maraqi-order";
import { foldHizb, type QuranDayType, reviewSliceForDay } from "@/lib/muddakir";
import { prisma } from "@/lib/prisma";
import { MIN_GROUP } from "@/lib/program-reports";
import { AYAH_LETTERS } from "./ayah-letters";
import { classCalendar } from "./class-days";
import { parseOutOfOrder } from "./hasad-memorized";
import { partitionByLines, unitLineWeights } from "./maraqi-consolidation";
import { loadDayEngineSettings } from "./muddakir-day";
import { loadHizb, loadPathStages } from "./muddakir-order";
import { wardsDone } from "./muddakir-ward";
import { attendanceMarks, lastPublishedDay, monthOf, previous, sectionAyahs } from "./program-reports";
import { ayahOrdinal, SURAH_AYAH_COUNTS } from "./quran-ordinal";
import { memorizedHizb } from "./quran-day-memorized";
import type { UnitRow } from "./track-units";

// ═══════════════ «أثر عطائك» (docs/DONOR_IMPACT.md) ═══════════════
// كلّ تلاوةٍ مسجّلة تُردّ إلى آياتها، ثمّ تُجمع صفحاتها وآياتها وحروفها. والآية الواحدة تُعدّ للطالب في اليوم مرّةً
// واحدة وإن دخلت في مقطعين، والحفظ الجديد يُعدّ أوّل مرّةٍ يُتقن فيها وحدها. وما لا مقطع له لا يُعدّ.

const AYAHS = 6237, KHATM: CertificateTemplate[] = [CertificateTemplate.KHATM, CertificateTemplate.MUDDAKIR_KHATM];
const kept = { deletedAt: null };
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
const dval = (iso: string) => new Date(`${iso}T00:00:00Z`);

interface Read { studentId: string; on: string; kind: Reading; ayahs: () => Iterable<number> }
const group = <T extends { studentId: string }>(rows: T[]): Map<string, T[]> => {
  const out = new Map<string, T[]>();
  for (const r of rows) { const mine = out.get(r.studentId); if (mine) mine.push(r); else out.set(r.studentId, [r]); }
  return out;
};
const unitSpan = (u: UnitRow) => sectionAyahs({ hifzFromSurah: u.startSurah, hifzFromAyah: u.startAyah, hifzToSurah: u.endSurah, hifzToAyah: u.endAyah });
function* all(parts: Iterable<Iterable<number>>): Generator<number> { for (const p of parts) yield* p; }

/** صفحات المصحف: قدر كلّ آيةٍ من وجهها، وآيات كلّ وجه. */
async function mushaf(db: PrismaClient) {
  const weight = new Float64Array(AYAHS), of = new Map<number, number[]>();
  for (const p of await db.mushafFace.findMany()) {
    const from = ayahOrdinal(p.fromSurah, p.fromAyah), to = ayahOrdinal(p.toSurah, p.toAyah);
    of.set(p.page, Array.from({ length: to - from + 1 }, (_, i) => from + i));
    weight.fill(1 / (to - from + 1), from, to + 1);
  }
  const pages = function* (list: Iterable<number>): Generator<number> { for (const p of list) yield* of.get(p) ?? []; };
  const between = (a: number, b: number) => pages(Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i));
  return { weight, pages, between };
}
type Mushaf = Awaited<ReturnType<typeof mushaf>>;

/** الحلقات: المقطع المتقن، ووحدات الترسيخ والمراجعة كما عيّنها مسار الطالب يومئذٍ، ومقاطع الحصاد. */
async function circleReads(db: PrismaClient, isClassDay: (d: Date) => boolean): Promise<Read[]> {
  const [sessions, assignments, placements, hasad] = await Promise.all([
    db.dailySession.findMany({
      where: { student: kept, OR: [{ hifzMastered: true }, { tarseekhDone: true }, { murajaahCount: { gt: 0 } }] }, orderBy: { date: "asc" },
      select: { studentId: true, date: true, hifzMastered: true, hifzFromSurah: true, hifzFromAyah: true, hifzToSurah: true, hifzToAyah: true, tarseekhDone: true, murajaahCount: true },
    }),
    db.trackAssignment.findMany({ where: { student: kept }, orderBy: { startedAt: "desc" }, select: { studentId: true, trackId: true, startedAt: true, track: { select: { tarseekhUnits: true, reviewDaysPerWeek: true } } } }),
    db.maraqiPlacement.findMany(),
    db.hasad.findMany({ where: { student: kept, conductedAt: { not: null }, result: { not: null } }, select: { studentId: true, conductedAt: true, fromSurah: true, fromAyah: true, toSurah: true, toAyah: true } }),
  ]);
  const units = new Map<string, UnitRow[]>(), weights = new Map<string, Map<number, number>>();
  for (const u of await db.trackUnit.findMany({ where: { trackId: { in: [...new Set(assignments.map((a) => a.trackId))] } }, orderBy: { unitNo: "asc" } })) units.set(u.trackId, [...(units.get(u.trackId) ?? []), u]);
  for (const [id, list] of units) weights.set(id, await unitLineWeights(list, db));
  const tracks = group(assignments), placed = new Map(placements.map((p) => [p.studentId, p]));

  const out: Read[] = hasad.map((h) => ({ studentId: h.studentId, on: makkahDayDate(h.conductedAt!), kind: "sard", ayahs: () => sectionAyahs({ hifzFromSurah: h.fromSurah, hifzFromAyah: h.fromAyah, hifzToSurah: h.toSurah, hifzToAyah: h.toAyah }) }));
  for (const [studentId, mine] of group(sessions)) {
    const p = placed.get(studentId), at = p?.reachedSurah != null ? maraqiKey(p.reachedSurah, p.reachedAyah ?? 1) : null, ooo = parseOutOfOrder(p?.outOfOrder);
    const placedOn = p ? makkahDayDate(p.updatedAt) : null, firstPlaced = p ? makkahDayDate(p.createdAt) : null;
    let before: number | null = null, since: number | null = null; // أبعد ما أتقنه قبل اليوم: كلّه، ومنذ آخر تسكين
    for (const s of mine) {
      const on = isoOf(s.date), t = tracks.get(studentId)?.find((a) => makkahDayDate(a.startedAt) <= on) ?? tracks.get(studentId)?.at(-1);
      const list = t ? units.get(t.trackId) ?? [] : [];
      const push = (kind: Reading, picked: UnitRow[]) => { if (picked.length) out.push({ studentId, on, kind, ayahs: () => all(picked.map(unitSpan)) }); };
      if (t && list.length && isClassDay(s.date) && (s.tarseekhDone || s.murajaahCount)) {
        // التسكين الأخير يلغي ما قبله، ومن كان قبله فمن جلساته.
        const upTo: number | null = placedOn && placedOn <= on ? (since === null ? at : Math.max(since, at ?? since)) : (before ?? (firstPlaced && firstPlaced <= on ? at : null));
        const reached = upTo === null ? 0 : list.filter((u) => maraqiKey(u.startSurah, u.startAyah) <= upTo).length, cut = Math.max(0, reached - t.track.tarseekhUnits);
        if (s.tarseekhDone) push("tarseekh", list.slice(cut, reached));
        if (s.murajaahCount) {
          const extra = list.slice(reached).filter((u) => ooo.some((r) => maraqiKey(u.startSurah, u.startAyah) >= maraqiKey(r.fromSurah, r.fromAyah) && maraqiKey(u.endSurah, u.endAyah) <= maraqiKey(r.toSurah, r.toAyah)));
          const stock = [...list.slice(0, cut), ...extra], days = Math.max(1, t.track.reviewDaysPerWeek);
          const first = partitionByLines(stock, weights.get(t.trackId)!, days)[s.date.getUTCDay() % days]?.[0], start = Math.max(0, first ? stock.indexOf(first) : 0);
          push("review", Array.from({ length: Math.min(s.murajaahCount, stock.length) }, (_, i) => stock[(start + i) % stock.length]!));
        }
      }
      if (s.hifzMastered && s.hifzFromSurah !== null && s.hifzToSurah !== null) {
        const section = { ...s, hifzFromSurah: s.hifzFromSurah, hifzToSurah: s.hifzToSurah };
        // ما أُتقن خارج أيّام الحلقات لا يُعدّ، لكنّه محفوظٌ من قبل: يُعلَم عند الجمع.
        out.push({ studentId, on: isClassDay(s.date) ? on : `-${on}`, kind: "hifz", ayahs: () => sectionAyahs(section) });
        const last = maraqiKeySpan({ fromSurah: s.hifzFromSurah, fromAyah: s.hifzFromAyah ?? 1, toSurah: s.hifzToSurah, toAyah: s.hifzToAyah ?? 1 }, (x) => SURAH_AYAH_COUNTS[x]!).last;
        before = Math.max(before ?? 0, last);
        if (placedOn && on >= placedOn) since = Math.max(since ?? 0, last);
      }
    }
  }
  return out;
}

/** مُدَّكِر: الوجه يوم حُفظ، والربط ترسيخ، وشريحة المراجعة والأوراد مراجعة، وبرنامج الحصاد والسرد عند المختبِر سرد. */
async function hafizReads(db: PrismaClient, m: Mushaf, now: Date): Promise<Read[]> {
  const [faces, days, profiles, wards, allEvents, recitations, quranDays] = await Promise.all([
    db.muddakirFace.findMany({ where: { state: { not: MuddakirFaceState.NEW } } }),
    db.muddakirDay.findMany({ where: { OR: [{ ribatDone: true }, { reviewDone: true }] }, select: { studentId: true, dayDate: true, ribatDone: true, reviewDone: true } }),
    db.muddakirProfile.findMany({ select: { studentId: true, track: true, reviewCycleDays: true } }),
    db.muddakirEvent.findMany({ where: { type: "WARD_COMPLETE" }, distinct: ["studentId"], select: { studentId: true } }),
    db.quranDayEvent.findMany({ orderBy: { seq: "asc" } }),
    db.muddakirRecitation.findMany({ where: { passed: true, isLegacy: false }, select: { studentId: true, kind: true, stage: true, recitedOn: true } }),
    db.quranDay.findMany({ where: { closedAt: { not: null } }, select: { id: true, openedAt: true } }),
  ]);
  const dayOf = new Map(quranDays.map((d) => [d.id, makkahDayDate(d.openedAt)])), events = allEvents.filter((e) => dayOf.has(e.dayId));
  const out: Read[] = [];
  if (!faces.length) return out;
  const ids = new Set((await db.student.findMany({ where: { ...kept, id: { in: [...new Set([...faces, ...days, ...wards, ...events, ...recitations].map((x) => x.studentId))] } }, select: { id: true } })).map((s) => s.id));
  const facesOf = group(faces), profileOf = new Map(profiles.map((p) => [p.studentId, p]));
  for (const f of faces) if (f.firstMemorizedOn) out.push({ studentId: f.studentId, on: isoOf(f.firstMemorizedOn), kind: "hifz", ayahs: () => m.pages([f.page]) });

  const windows = days.some((d) => d.ribatDone) ? (await loadDayEngineSettings(db)).ribatWindowDays : {};
  for (const d of days) {
    const on = isoOf(d.dayDate), mine = facesOf.get(d.studentId) ?? [], profile = profileOf.get(d.studentId);
    const inReview = (f: (typeof mine)[number]) => f.state === MuddakirFaceState.IN_REVIEW && (!f.reviewEnteredOn || isoOf(f.reviewEnteredOn) < on);
    if (d.ribatDone && profile) {
      // نافذة الربط كما كانت يومئذٍ (lib/muddakir/ribat): بعد أمس، ولم يخرج إلى المراجعة.
      const oldest = addDays(on, -(windows[String(profile.track)] ?? 0));
      const pages = mine.filter((f) => f.firstMemorizedOn && !inReview(f) && isoOf(f.firstMemorizedOn) <= addDays(on, -2) && (isoOf(f.firstMemorizedOn) >= oldest || !f.heardAt || makkahDayDate(f.heardAt) >= on)).map((f) => f.page);
      out.push({ studentId: d.studentId, on, kind: "tarseekh", ayahs: () => m.pages(pages) });
    }
    if (d.reviewDone) {
      const pages = reviewSliceForDay(mine.filter(inReview).map((f) => ({ page: f.page })), Math.max(1, profile?.reviewCycleDays ?? 7), on).map((f) => f.page);
      out.push({ studentId: d.studentId, on, kind: "review", ayahs: () => m.pages(pages) });
    }
  }

  const hizb = events.length || wards.length ? await loadHizb(db) : [];
  const juzPages = (from: number, count: number) => all(hizb.filter((h) => h.juz >= from && h.juz < from + count).map((h) => m.between(h.startPage, h.endPage)));
  for (const { studentId } of wards) {
    if (!ids.has(studentId)) continue;
    for (const [on, list] of await wardsDone(db, studentId, now)) for (const w of list) out.push({ studentId, on, kind: "review", ayahs: () => juzPages(w.fromJuz, w.count) });
  }

  // برنامج الحصاد: ما أنهاه المسمّع من محفوظه، كما يُحسب في تقريره.
  const memorized = events.length ? await memorizedHizb(db, [...new Set(events.map((e) => e.studentId))]) : null;
  const heard = new Map<string, typeof events>();
  for (const e of events) { const key = `${e.dayId} ${e.studentId}`, list = heard.get(key); if (list) list.push(e); else heard.set(key, [e]); }
  for (const list of heard.values()) {
    const { studentId, dayId } = list[0]!;
    for (const h of memorized!.of(studentId)) {
      const mine = list.filter((e) => e.hizb === h.hizb).map((e) => ({ ...e, type: e.type as QuranDayType }));
      if (mine.length && foldHizb(mine).finished) out.push({ studentId, on: dayOf.get(dayId)!, kind: "sard", ayahs: () => all(h.ranges.map(([a, b]) => m.between(a, b))) });
    }
  }
  if (recitations.length) {
    const stages = await loadPathStages(db);
    for (const r of recitations) {
      const s = r.kind === "STAGE" ? stages.find((x) => x.stage === r.stage) : { startPage: 1, endPage: 604 };
      if (s) out.push({ studentId: r.studentId, on: isoOf(r.recitedOn), kind: "sard", ayahs: () => m.between(s.startPage, s.endPage) });
    }
  }
  return out.filter((r) => ids.has(r.studentId));
}

/** بدايات المدد: آخر سبعة أيّام، والشهر الهجريّ، وثلاثة أشهرٍ به، والسنة الهجريّة من محرّم، ومن أوّل يوم. */
export function periodStarts(today: string, first: string): Record<Period, string> {
  const month = monthOf(today);
  let year = month;
  while (hijriParts(year.from).month > 1) year = previous(year);
  return { week: addDays(today, -6), month: month.from, quarter: previous(previous(month)).from, year: year.from, all: first < today ? first : today };
}

// في اليوم الواحد: الحفظ الجديد أوّلاً، ثمّ السرد، فالترسيخ، فالمراجعة.
const RANK: Record<Reading, number> = { hifz: 0, sard: 1, tarseekh: 2, review: 3 };
interface Sum { pages: number; ayahs: number; letters: number; people: Set<string> }
const zero = (): Sum => ({ pages: 0, ayahs: 0, letters: 0, people: new Set() });
const enough = (n: number): number | null => (n >= MIN_GROUP ? n : null);

export async function donorImpact(db: PrismaClient = prisma, now: Date = new Date()): Promise<DonorImpact> {
  const today = makkahDayDate(now), [m, calendar] = await Promise.all([mushaf(db), classCalendar(db, now)]);
  const [circle, hafiz, enrollments, certificates, quranDays, day] = await Promise.all([
    circleReads(db, calendar.isClassDay), hafizReads(db, m, now),
    db.enrollment.findMany({ where: { student: kept }, select: { studentId: true, startedAt: true, endedAt: true } }),
    db.certificate.findMany({ where: { template: { in: KHATM }, revokedAt: null, student: kept }, select: { studentId: true, issuedAt: true } }),
    db.quranDay.findMany({ where: { closedAt: { not: null } }, select: { id: true } }), lastPublishedDay(db),
  ]);
  const marks = await attendanceMarks(db, calendar.dates({ lte: dval(today) }), quranDays.map((d) => d.id));
  const reads = [...circle, ...hafiz].filter((r) => r.on.replace(/^-/, "") <= today);
  let first = today;
  for (const x of [...reads, ...marks]) if (!x.on.startsWith("-") && x.on < first) first = x.on;
  const starts = periodStarts(today, first);
  const sums = Object.fromEntries(PERIODS.map((p) => [p, Object.fromEntries(READINGS.map((k) => [k, zero()])) as Record<Reading, Sum>])) as Record<Period, Record<Reading, Sum>>;

  for (const mine of group(reads).values()) {
    const known = new Uint8Array(AYAHS), seen = new Int32Array(AYAHS);
    let turn = 0, last = "";
    for (const r of chartOrder(mine.map((x) => ({ ...x, day: x.on.replace(/^-/, "") })).sort((a, b) => RANK[a.kind] - RANK[b.kind]), (x) => x.day)) {
      if (r.day !== last) { turn++; last = r.day; }
      let pages = 0, ayahs = 0, letters = 0;
      for (const at of r.ayahs()) {
        if (seen[at] === turn) continue;
        if (r.kind === "hifz") { if (known[at]) continue; known[at] = 1; }
        if (r.on.startsWith("-")) continue;
        seen[at] = turn; pages += m.weight[at]!; ayahs++; letters += AYAH_LETTERS[at]!;
      }
      if (ayahs) for (const p of PERIODS) if (r.day >= starts[p]) { const s = sums[p][r.kind]; s.pages += pages; s.ayahs += ayahs; s.letters += letters; s.people.add(r.studentId); }
    }
  }

  const impact = (p: Period): Impact => {
    const from = starts[p], shown = READINGS.filter((k) => sums[p][k].people.size >= MIN_GROUP);
    // المجموع ممّا يظهر وحده، فلا يُعرف المخفيّ بالطرح.
    const parts = Object.fromEntries(READINGS.map((k) => [k, shown.includes(k) ? Math.round(sums[p][k].pages) : null])) as Impact["parts"];
    const total = (of: (s: Sum) => number) => (shown.length ? shown.reduce((a, k) => a + of(sums[p][k]), 0) : null);
    const mine = marks.filter((x) => x.on >= from && x.value), came = mine.filter((x) => x.value === 2).length;
    return {
      from, to: today, parts, pages: shown.length ? shown.reduce((a, k) => a + parts[k]!, 0) : null, ayahs: total((s) => s.ayahs), letters: total((s) => s.letters),
      people: enough(new Set(enrollments.filter((e) => makkahDayDate(e.startedAt) <= today && (!e.endedAt || makkahDayDate(e.endedAt) >= from)).map((e) => e.studentId)).size),
      attendance: new Set(mine.map((x) => x.studentId)).size >= MIN_GROUP ? Math.round((came / mine.length) * 100) : null,
      khatm: enough(new Set(certificates.filter((c) => makkahDayDate(c.issuedAt) >= from).map((c) => c.studentId)).size),
    };
  };
  return { periods: Object.fromEntries(PERIODS.map((p) => [p, impact(p)])) as DonorImpact["periods"], harvest: day && harvestOf(day) };
}

function harvestOf(d: NonNullable<Awaited<ReturnType<typeof lastPublishedDay>>>): Harvest | null {
  const attended = d.attendance?.attended ?? 0;
  if (attended < MIN_GROUP) return null;
  return { date: d.date, makeup: d.makeup, juz: d.juz, faces: d.faces, attended, listeners: enough(d.listeners), excellent: d.mastery?.excellent ?? null, pass: d.mastery?.pass ?? null };
}
