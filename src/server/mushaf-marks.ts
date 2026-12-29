import { MuddakirErrorSource, Role, type PrismaClient } from "@prisma/client";

import { makkahDayDate } from "@/lib/muddakir";
import { inRange, posKey, type MarkKind, type MushafPos, type PastSpot, type TodayMark } from "@/lib/mushaf/marks";
import { pageOf } from "@/lib/mushaf/pages";
import { prisma } from "@/lib/prisma";
import { assertCanRecordListening, setUnitErrors, type SetUnitErrorsResult } from "./daily-session";
import { aerr, verr } from "./errors";
import { canExamine } from "./examiner-eligibility";
import { isExaminerCapable, muddakirCaps } from "./muddakir-staff";
import { supervisedIds } from "./muddakir-scope";
import { assertCanActOnHafiz, logMeeting } from "./muddakir-supervisor";
import { day, lineOf, setMark } from "./mushaf-mark-store";

// ═══════════════ مواضع الأخطاء على المصحف (بند ١٢) ═══════════════
// العلامة موضعٌ لا حساب: العدّ يبقى في جداوله (أخطاء الوحدة، والحصاد، وعلاج مُدَّكِر، واليوم القرآنيّ)
// وبقواعدها نفسها، ويُستدعى هنا من العلامة بدل إدخاله مرّتين.

// ── التسميع اليوميّ (المعلّم ومن يسمّع بإسناده) ──

/** أقصى أخطاء الوحدة في اليوم (setUnitErrors). */
const UNIT_MAX = 3;

export interface ReciteMarkInput {
  actorId: string; studentId: string; date: string; source: "HIFZ" | "TARSEEKH" | "MURAJAAH";
  /** وحدة الترسيخ أو المراجعة التي وقع فيها الموضع. */
  sessionId: string | null;
  pos: MushafPos; kind: MarkKind | null;
}

/**
 * علامةٌ في تسميع اليوم. في الترسيخ والمراجعة تصير أخطاء الوحدة بعدد مواضع «خطأ» فيها اليوم (بحدّها الأعلى
 * القائم 3) وبالحكم ٥ نفسه؛ والتردّد لا يُعدّ خطأً. والحفظ لا عدّ فيه، فتُحفظ مواضعه وحدها.
 */
export async function markRecitation(a: ReciteMarkInput, db: PrismaClient = prisma): Promise<{ count: number | null } & Partial<SetUnitErrorsResult>> {
  await assertCanRecordListening(a.actorId, a.studentId, db, a.date);
  if (a.sessionId) {
    const unit = await db.dailySession.findUnique({ where: { id: a.sessionId }, select: { studentId: true, hifzFromSurah: true, hifzFromAyah: true, hifzToSurah: true, hifzToAyah: true } });
    if (!unit || unit.studentId !== a.studentId || !unit.hifzFromSurah) throw verr("savedSegmentNotFound");
    if (!inRange(a.pos, { fromSurah: unit.hifzFromSurah, fromAyah: unit.hifzFromAyah!, toSurah: unit.hifzToSurah!, toAyah: unit.hifzToAyah! })) throw verr("invalidPosition");
  }
  const { sessionId } = a;
  const marked = async () => Math.min(UNIT_MAX, await db.mushafMark.count({ where: { studentId: a.studentId, refId: sessionId, date: day(a.date), kind: "ERROR", removedAt: null } }));
  const counted = sessionId && a.source !== "HIFZ";
  // ما أُدخل بالزرّ دون موضعٍ يبقى فوق ما ظُلِّل.
  const byHand = counted ? Math.max(0, (await db.reviewError.count({ where: { sessionId, date: day(a.date) } })) - (await marked())) : 0;
  await db.$transaction((tx) => setMark(tx, { ...a, refId: sessionId, recordedBy: a.actorId }));
  if (!counted) return { count: null };
  const count = Math.min(UNIT_MAX, (await marked()) + byHand);
  return { count, ...(await setUnitErrors({ studentId: a.studentId, sessionId, errorCount: count, date: a.date, actorId: a.actorId }, db)) };
}

// ── مُدَّكِر: لقاء المشرف ──

/** «خطأ» يفتح موضع علاجٍ بمصدر المشرف كما كان يُدخل بالصفحة والسطر، وإزالته تلغي ما فتحته هذه الضغطة. */
export async function markMeeting(a: { actorId: string; studentId: string; pos: MushafPos; line: number; kind: MarkKind | null }, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  const { deputy } = await assertCanActOnHafiz(db, a.actorId, a.studentId, { now, deputyMay: true });
  const date = makkahDayDate(now);
  const page = pageOf(a.pos.surah, a.pos.ayah);
  const lineNo = await lineOf(db, page, a.pos, a.line);
  if (!lineNo) throw verr("positionNotInMushaf");
  await db.$transaction(async (tx) => {
    const at = { studentId: a.studentId, source: "MUDDAKIR", date: day(date), removedAt: null };
    const was = await tx.mushafMark.findFirst({ where: { ...at, ...a.pos }, select: { refId: true } });
    let refId: string | null = null;
    if (a.kind === "ERROR") {
      const open = await tx.muddakirError.findFirst({ where: { studentId: a.studentId, page, lineNo, resolvedAt: null }, select: { id: true } });
      // موضعٌ فتحته علامةٌ يُربط بها؛ وما كان مفتوحاً قبلها لا تملكه، فلا تلغيه إزالتها.
      if (!open) refId = (await tx.muddakirError.create({ data: { studentId: a.studentId, page, lineNo, source: MuddakirErrorSource.SUPERVISOR, openedOn: day(date), recordedById: a.actorId } })).id;
      else if (await tx.mushafMark.count({ where: { refId: open.id } })) refId = open.id;
    }
    await setMark(tx, { studentId: a.studentId, source: "MUDDAKIR", refId, date, recordedBy: a.actorId, pos: a.pos, kind: a.kind });
    await logMeeting(tx, { actorId: a.actorId, studentId: a.studentId, deputy }, a.kind ?? "UNMARK", { page, line: lineNo });
    if (was?.refId && was.refId !== refId && !(await tx.mushafMark.count({ where: { refId: was.refId, removedAt: null } })))
      await tx.muddakirError.deleteMany({ where: { id: was.refId, openedOn: day(date), cleanSessions: 0, resolvedAt: null } });
  });
}

// ── من يرى مواضع من ──

/** «me» أو بلا معرّف ⟵ سجلّ صاحب الحساب. */
export async function studentOf(userId: string, asked: unknown, db: PrismaClient = prisma): Promise<string> {
  if (typeof asked === "string" && asked && asked !== "me") return asked;
  const mine = await db.student.findUnique({ where: { userId }, select: { id: true } });
  if (!mine) throw verr("noStudentRecordLinked");
  return mine.id;
}

/** الطالب نفسه، ووليّ أمره، ومعلّمه وعريف حلقته ومن ينوب اليوم، ومشرفه ومسمّعه في مُدَّكِر، والإدارة. */
export async function assertCanSeeMarks(actor: { id: string; roles: Role[] }, studentId: string, db: PrismaClient = prisma): Promise<void> {
  const student = await db.student.findUnique({ where: { id: studentId }, select: { userId: true } });
  if (!student) throw aerr("marksNotYours");
  if (student.userId === actor.id || actor.roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER)) return;
  if (await db.guardianLink.findFirst({ where: { guardianId: actor.id, studentId, status: { not: "UNLINKED" } }, select: { id: true } })) return;
  if (await db.muddakirListening.findFirst({ where: { listenerUserId: actor.id, studentId, endedAt: null }, select: { id: true } })) return;
  if (await db.quranDayTurn.findFirst({ where: { listenerUserId: actor.id, studentId, endedAt: null }, select: { id: true } })) return;
  const hafiz = await db.muddakirProfile.findUnique({ where: { studentId }, select: { studentId: true } });
  if (hafiz) {
    const caps = await muddakirCaps(db, actor);
    if (caps.manage || caps.admin) return;
    if (caps.supervise && (await supervisedIds(db, actor.id)).includes(studentId)) return;
    if (await isExaminerCapable(db, actor.id)) return;
  }
  // مختبِر الحصاد: من ليس معلّمَ الطالب ولا عريفَه (م١)، وهو من يسجّل أخطاءه.
  if (actor.roles.includes(Role.RECITER) && (await canExamine({ examinerUserId: actor.id, studentId }, db))) return;
  if (await assertCanRecordListening(actor.id, studentId, db, makkahDayDate(new Date())).then(() => true, () => false)) return;
  throw aerr("marksNotYours");
}

/**
 * مواضع الطالب مجموعةً، الأحدث أوّلاً. `before`: ما قبل ذلك اليوم وحده (الباهت في المصحف أثناء التسميع)،
 * ومعه علامات اليوم نفسه. ومنها آيات أخطاء الحصاد المسجّلة قبل المصحف (بلا كلمة).
 */
export async function studentSpots(studentId: string, before: string | null, db: PrismaClient = prisma): Promise<{ spots: PastSpot[]; today: TodayMark[] }> {
  const [rows, reviews, old] = await Promise.all([
    db.mushafMark.findMany({ where: { studentId, removedAt: null }, orderBy: { createdAt: "asc" } }),
    db.mushafReview.findMany({ where: { studentId }, orderBy: { reviewedAt: "asc" } }),
    db.hasadPageError.findMany({ where: { hasad: { studentId, conductedAt: { not: null } }, surah: { not: null }, ayah: { not: null } }, select: { hasadId: true, surah: true, ayah: true, hasad: { select: { conductedAt: true } } } }),
  ]);
  const marked = new Set(rows.filter((r) => r.source === "HASAD").map((r) => r.refId));
  const all = [
    ...rows.map((r) => ({ surah: r.surah, ayah: r.ayah, word: r.word, kind: r.kind as MarkKind, date: r.date.toISOString().slice(0, 10), at: r.createdAt })),
    ...old.filter((o) => !marked.has(o.hasadId)).map((o) => ({ surah: o.surah!, ayah: o.ayah!, word: 0, kind: "ERROR" as MarkKind, date: makkahDayDate(o.hasad.conductedAt!), at: o.hasad.conductedAt! })),
  ].filter((m) => !before || m.date < before);
  const spots = new Map<string, PastSpot & { at: Date }>();
  for (const m of all) {
    const k = posKey(m), had = spots.get(k);
    spots.set(k, {
      surah: m.surah, ayah: m.ayah, word: m.word, page: pageOf(m.surah, m.ayah),
      kind: had?.kind === "ERROR" ? "ERROR" : m.kind, times: (had?.times ?? 0) + 1,
      last: had && had.last > m.date ? had.last : m.date, at: had && had.at > m.at ? had.at : m.at, reviewed: null,
    });
  }
  for (const r of reviews) {
    const s = spots.get(posKey(r));
    if (s && r.reviewedAt >= s.at) s.reviewed = makkahDayDate(r.reviewedAt);
  }
  return {
    spots: [...spots.values()].sort((a, b) => b.last.localeCompare(a.last) || a.surah - b.surah || a.ayah - b.ayah || a.word - b.word)
      .map((s) => ({ surah: s.surah, ayah: s.ayah, word: s.word, page: s.page, kind: s.kind, times: s.times, last: s.last, reviewed: s.reviewed })),
    today: before ? rows.filter((r) => r.date.toISOString().slice(0, 10) === before)
      .map((r) => ({ surah: r.surah, ayah: r.ayah, word: r.word, kind: r.kind as MarkKind, source: r.source, refId: r.refId })) : [],
  };
}

/** «راجعت هذا الموضع». لا يُقبل لموضعٍ لا خطأ فيه، ولا يتكرّر إن رُوجع. */
export async function reviewSpot(actorId: string, studentId: string, pos: MushafPos, db: PrismaClient = prisma): Promise<{ reviewed: string }> {
  const spot = (await studentSpots(studentId, null, db)).spots.find((s) => posKey(s) === posKey(pos));
  if (!spot) throw verr("invalidPosition");
  if (!spot.reviewed) await db.mushafReview.create({ data: { studentId, ...pos, reviewedBy: actorId } });
  return { reviewed: spot.reviewed ?? makkahDayDate(new Date()) };
}
