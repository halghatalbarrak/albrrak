/**
 * عدد ما في كلّ تبويب، دون فتحه. لكلّ تبويبٍ عدُّ القائمة نفسها التي تعرضها صفحته وبنطاق صاحبها:
 * القوائم بعدد عناصرها، والطلبات والاعتمادات بالمنتظر للقرار وحده. وما لا قائمة فيه أو لا يملك فتحه فبلا عدد.
 */
import { ApprovalKind, ApprovalStatus, ProgramKey, Role, StageKind, type PrismaClient } from "@prisma/client";

import { findActiveItem, navSections } from "@/components/ui/nav";
import { MUDDAKIR_HOME, hasStudentPage } from "@/lib/home-for";
import type { AdminMode } from "@/lib/admin-mode";
import { prisma } from "@/lib/prisma";
import { studentIn } from "./admin-modes";
import { listAnnualHolidays } from "./annual-holidays";
import { countPendingApplications } from "./application";
import { listRecordableCircles } from "./attendance";
import { periodCircles } from "./circle-period";
import { getPlacementBoard } from "./circle-placement";
import { getSubstitutePage } from "./circle-substitute";
import { listPointItems } from "./economy";
import { countGamiStudents } from "./gamification/students";
import { listAllReferenceValues } from "./list-values";
import { countLoginLinks } from "./login-links";
import { countPendingSuggestions } from "./gift-suggestions";
import { listMarketItems, listPendingGuardianGifts, listSellableItems } from "./market";
import { countDeputies } from "./muddakir-deputy";
import { countTrials } from "./muddakir-trial";
import { listHafizForSupervisor } from "./muddakir-enrollment";
import { countContacts } from "./needs";
import { enrolledHafizIds } from "./muddakir-profile";
import { decidesRequests, listPendingRequests } from "./muddakir-requests";
import { listTrackRequests } from "./muddakir-track";
import { muddakirCaps, type MuddakirCaps } from "./muddakir-staff";
import { listPendingApprovals } from "./pending";
import { absencePending } from "./quran-day-absence";
import { countCirclesDay } from "./report-daily";
import { listJourneyStudents } from "./student-journey";
import { freshChatMessages } from "./suspension-chat";
import { listTrashItems } from "./trash";

/** n: عناصر القائمة. pending: ما ينتظر القرار (شارةٌ بارزة). */
export interface TabCount { n?: number; pending?: number }

interface Ctx { id: string; roles: Role[]; caps: MuddakirCaps; mode?: AdminMode; db: PrismaClient }
type Counter = (c: Ctx) => Promise<TabCount | null>;

const list = (of: (c: Ctx) => Promise<number>): Counter => async (c) => ({ n: await of(c) });
const waiting = (of: (c: Ctx) => Promise<number>): Counter => async (c) => ({ pending: await of(c) });

/** حفّاظ من يرى الكلّ، أو حفّاظ المشرف وحدهم. */
const huffaz = async ({ id, caps, db }: Ctx, all = caps.manage || caps.admin): Promise<number> =>
  all
    ? db.muddakirProfile.count({ where: { studentId: { in: [...(await enrolledHafizIds(db))] } } })
    : (await listHafizForSupervisor(id, db)).length;

const staffOf = (role?: "SUPERVISOR" | "EXAMINER") => list(({ db }) => db.muddakirStaff.count({ where: { endedAt: null, ...(role ? { role } : {}) } }));

const steps = (program: ProgramKey, kind: StageKind) => list(({ db }) => db.stage.count({ where: { program: { key: program }, kind } }));

const children = list(({ id, db }) => db.guardianLink.count({ where: { guardianId: id, status: { not: "UNLINKED" }, student: { deletedAt: null } } }));
/** ما له نظيرٌ في كلّ جانب: طلابه وحدهم. */
const perSide = (mode: AdminMode, base: string): Record<string, Counter> => ({
  [`${base}/students`]: list(({ db }) => db.student.count({ where: { deletedAt: null, ...studentIn(mode) } })),
  [`${base}/approvals`]: waiting(async ({ db }) => {
    const a = await listPendingApprovals(mode, db);
    return a.transitions.length + a.graduations.length + a.others.length;
  }),
});

const COUNTERS: Record<string, Counter> = {
  ...perSide("circles", "/admin"),
  ...perSide("muddakir", "/admin/muddakir"),
  "/admin/placement": waiting(async ({ id, db }) => {
    const b = await getPlacementBoard(id, db);
    return b.waiting.length + b.position.length;
  }),
  "/admin/attendance": list(async ({ id, db }) => (await listRecordableCircles(id, db)).length),
  "/admin/attendance/period": list(async (c) => (await periodCircles(c, c.db)).length),
  "/admin/report": list(async (c) => (await listJourneyStudents(c, c.db)).length),
  "/admin/circles": list(({ db }) => db.circle.count({ where: { deletedAt: null } })),
  "/admin/attendance-lock": waiting(({ db }) => db.approval.count({ where: { kind: ApprovalKind.ATTENDANCE_UNLOCK, status: ApprovalStatus.PENDING } })),
  "/admin/arifs": list(async ({ id, db }) =>
    db.arifAppointment.count({ where: { endedAt: null, circleId: { in: (await listRecordableCircles(id, db)).map((x) => x.id) } } })),
  "/admin/substitutes": list(async ({ id, db }) => {
    const { given, received } = await getSubstitutePage(id, db);
    return given.length + received.length;
  }),
  "/admin/applications": waiting(async ({ db }) => (await countPendingApplications(db)).pending),
  "/admin/enrollment": list(({ db }) => db.student.count({ where: { deletedAt: null, ...studentIn("circles") } })),
  "/admin/report/today": list(({ id, roles, db }) => countCirclesDay(roles.includes(Role.SUPER_ADMIN) || roles.includes(Role.CIRCLE_MANAGER) ? null : id, db)),
  "/programs/maraqi": steps(ProgramKey.MARAQI, StageKind.MAIN_STAGE),
  "/programs/civil-base": steps(ProgramKey.QAIDAH_MADANIYYAH, StageKind.CHAPTER),
  "/admin/economy": list(async ({ id, db }) => (await listPointItems(id, db)).length),
  "/admin/gamification": list((c) => countGamiStudents(c, c.mode, c.db)),
  "/admin/market": async ({ id, db }) => {
    const [items, gifts, suggestions] = await Promise.all([listMarketItems(id, db), listPendingGuardianGifts(id, db), countPendingSuggestions(db)]);
    return { n: items.length, pending: gifts.length + suggestions };
  },
  "/admin/needs": waiting(({ db }) => countContacts(db)),
  "/sell": list(async ({ id, db }) => (await listSellableItems(id, db)).length),

  [MUDDAKIR_HOME]: list((c) => huffaz(c)),
  "/admin/muddakir": list((c) => huffaz(c)),
  "/admin/muddakir/follow": list((c) => huffaz(c)),
  "/muddakir/supervisor": list((c) => huffaz(c, c.caps.manage)),
  "/admin/muddakir/quran-day": list(({ db }) => db.quranDay.count()),
  "/admin/muddakir/absence": waiting(async ({ id, roles, caps, db }) => (await absencePending(roles, await decidesRequests(caps, db), db)) + (await freshChatMessages({ id, roles }, db))),
  "/admin/muddakir/listeners": list(async ({ db }) => db.user.count({ where: { deletedAt: null, id: { in: (await db.muddakirListener.findMany({ select: { userId: true } })).map((x) => x.userId) } } })),
  "/admin/muddakir/supervisors": staffOf("SUPERVISOR"),
  "/admin/muddakir/deputies": list(({ db }) => countDeputies(db)),
  "/admin/muddakir/trial": list(({ db }) => countTrials(db)),
  "/admin/muddakir/examiners": staffOf("EXAMINER"),
  "/admin/muddakir/staff": staffOf(),
  // الإداريّ يرى طلباته وحدها، ويُعدّ لمن يبتّ ما ينتظره.
  "/admin/muddakir/requests": waiting(async ({ id, caps, db }) => {
    const [decides, rows, tracks] = await Promise.all([decidesRequests(caps, db), listPendingRequests(db), caps.manage ? listTrackRequests(db) : []]);
    return rows.filter((r) => decides || r.requestedBy === id).length + tracks.length;
  }),

  "/guardian": children,
  "/guardian/journey": list(({ id, db }) => db.guardianLink.count({ where: { guardianId: id, status: "ACTIVE", student: { deletedAt: null, NOT: studentIn("muddakir") } } })), // رحلة الحافظ لا تظهر لوليّه
  "/guardian/screen": children, // شاشةٌ لكلّ ابن
  "/guardian/events": list(({ db }) => db.eventMeta.count({ where: { publishedAt: { not: null } } })),

  "/admin/users": list(({ db }) => db.user.count({ where: { deletedAt: null } })),
  "/admin/login-links": list(({ id, db }) => countLoginLinks(id, db)),
  "/admin/lists": list(async ({ db }) => {
    const { profile, ...rest } = await listAllReferenceValues(db);
    return [...Object.values(rest), ...Object.values(profile ?? {})].reduce((sum, x) => sum + x.length, 0);
  }),
  "/admin/holidays": list(async ({ db }) => (await listAnnualHolidays(db)).length),
  "/admin/trash": list(async ({ db }) => (await listTrashItems(db)).length),
};

/** أعداد تبويبات الصفحة `path` وحدها: ما يراه صاحبها في قائمته، فلا يُعدّ ما لا تبويب له عنده. */
export async function navCounts(
  actor: { id: string; roles: Role[] }, path: string, mode?: AdminMode, db: PrismaClient = prisma,
): Promise<Record<string, TabCount>> {
  const [caps, student] = await Promise.all([
    muddakirCaps(db, actor),
    db.student.findUnique({ where: { userId: actor.id }, select: { id: true, state: true } }),
  ]);
  const sections = navSections(actor.roles, caps.staffRoles, { hasStudent: hasStudentPage({ roles: actor.roles, student }), mode });
  const tabs = findActiveItem(sections, path)?.item.tabs ?? [];
  const ctx: Ctx = { ...actor, caps, mode, db };
  const rows = await Promise.all(tabs.map(async ({ href }) => {
    // تبويبٌ لا يملك صاحبه بياناته (أو تعذّر عدّه) يبقى بلا عدد، ولا يُسقط البقيّة.
    const count = await COUNTERS[href]?.(ctx).catch(() => null);
    return count ? [[href, count] as const] : [];
  }));
  return Object.fromEntries(rows.flat());
}

/** ما له عدد، ليحرس الاختبار ألّا يُضاف تبويبٌ منسيّ. */
export const COUNTED_TABS = Object.keys(COUNTERS);
