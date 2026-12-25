import { ActivationPurpose, GuardianLinkStatus, MuddakirStaffRole, ProgramKey, Role, type PrismaClient } from "@prisma/client";

import { loginMessage } from "@/i18n/ar/login-links";
import { fill, hijriDayMonth, weekday } from "@/lib/ui-format";
import { prisma } from "@/lib/prisma";
import { emailVariants, normalizeSaudiPhone } from "@/lib/phone";
import { computeAge } from "./age-policy";
import { type AuthProvider, defaultAuthProvider } from "./auth-provider";
import { aerr, verr } from "./errors";
import { emitEvent } from "./events";
import { ensureLogin } from "./login-account";
import { activeStaffRoles, jobRoles } from "./muddakir-staff";
import { activationUrl, createActivationLink, updateUserData } from "./user-management";

// ═══════════════ إرسال بيانات الدخول ═══════════════
// الحفّاظ: لمدير برنامج المُدَّكِر وللمدير التقنيّ (المدير العام). أولياء الأمور: للمدير التقنيّ والمشرف العام.
// كلّ إجراءٍ يتحقّق من نطاق صاحبه في الخادم، ومدير البرنامج لا يمسّ حساباً له دور كادرٍ أو إدارة.

export type LoginLinksTab = "HAFIZ" | "GUARDIAN";
export type LoginStatus = "NOT_SENT" | "SENT" | "ENTERED";
/** ما يمنع إرسال الرابط. */
export type LoginBlock = "STAFF" | "DISABLED" | "UNDER_13" | "NO_BIRTHDATE" | "NO_PHONE" | "BAD_PHONE" | "PHONE_TAKEN";

export interface LoginLinkRow {
  userId: string;
  name: string;
  phone: string | null;
  status: LoginStatus;
  block: LoginBlock | null;
  /** آخر إرسال: متى ومن. */
  sentAt: string | null;
  sentBy: string | null;
  /** أُرسل ولم يُستعمل، وانتهت مدّته أو أُبطل. */
  expired: boolean;
  /** اختار كلمة سرّه ولم يدخل بعد. */
  activated: boolean;
}

export const LOGIN_LINK_SENT = "LOGIN_LINK_SENT";

/** رقمٌ يصلح للدخول وللواتساب: جوالٌ سعوديّ، أو دوليّ برمز بلده. */
export function phoneForWhatsapp(phone: string): string | null {
  const canon = normalizeSaudiPhone(phone);
  if (canon.startsWith("966")) return /^9665\d{8}$/.test(canon) ? canon : null;
  return /^\s*(\+|00)/.test(phone) && /^[1-9]\d{9,14}$/.test(canon) ? canon : null;
}

/** التبويبات المسموحة. وexcludesStaff: صاحبها مدير برنامجٍ فقط. */
async function access(actorId: string, db: PrismaClient): Promise<{ tabs: LoginLinksTab[]; excludesStaff: boolean }> {
  const actor = await db.user.findUnique({ where: { id: actorId }, select: { roles: true } });
  if (!actor) throw aerr("userNotFound");
  const tech = actor.roles.includes(Role.TECH_ADMIN);
  const manager = (await activeStaffRoles(db, actorId)).includes(MuddakirStaffRole.MANAGER);
  const tabs: LoginLinksTab[] = [
    ...(tech || manager ? ["HAFIZ" as const] : []),
    ...(tech || actor.roles.includes(Role.SUPER_ADMIN) ? ["GUARDIAN" as const] : []),
  ];
  if (tabs.length === 0) throw aerr("notAuthorized");
  return { tabs, excludesStaff: !tech };
}

const inTab = (tab: LoginLinksTab) =>
  tab === "HAFIZ"
    ? { student: { is: { deletedAt: null, enrollments: { some: { endedAt: null, program: { key: ProgramKey.MUDDAKIR } } } } } }
    : { guardianOf: { some: { status: GuardianLinkStatus.ACTIVE, student: { deletedAt: null } } } };

const SELECT = { id: true, nameAsInId: true, phone: true, email: true, authId: true, roles: true, isActive: true, birthDate: true } as const;
interface Target { id: string; phone: string | null; roles: Role[]; isActive: boolean; birthDate: Date | null }

/** سبب المنع، أو null. الترتيب من الأثبت إلى ما يُصحَّح. */
function blockOf(u: Target, ctx: { tab: LoginLinksTab; staff: boolean; excludesStaff: boolean; taken: boolean }): LoginBlock | null {
  if (ctx.staff && ctx.excludesStaff) return "STAFF";
  if (!u.isActive) return "DISABLED";
  if (u.birthDate && computeAge(u.birthDate, new Date()) < 13) return "UNDER_13";
  if (!u.phone) return "NO_PHONE";
  if (!phoneForWhatsapp(u.phone)) return "BAD_PHONE";
  if (ctx.taken) return "PHONE_TAKEN";
  // لا حساب لمن دون ١٣ (م٤): الحافظ بلا تاريخ ميلادٍ لا يُعرف عمره.
  if (ctx.tab === "HAFIZ" && !u.birthDate) return "NO_BIRTHDATE";
  return null;
}

/** من دخل فعلاً، من خدمة الدخول. ولا جدول لها في الاختبار ⟵ مجموعةٌ فارغة. */
async function signedIn(authIds: string[], db: PrismaClient): Promise<Set<string>> {
  const [{ ok }] = await db.$queryRaw<{ ok: boolean | null }[]>`
    SELECT has_table_privilege(to_regclass('auth.users'), 'SELECT') AS ok`;
  if (!ok || authIds.length === 0) return new Set();
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT id::text AS id FROM auth.users WHERE last_sign_in_at IS NOT NULL AND id::text = ANY(${authIds})`;
  return new Set(rows.map((r) => r.id));
}

/** عدد أوّل تبويبٍ يراه، وهو ما تفتح عليه الصفحة. */
export async function countLoginLinks(actorId: string, db: PrismaClient = prisma): Promise<number> {
  const { tabs } = await access(actorId, db);
  return db.user.count({ where: { deletedAt: null, ...inTab(tabs[0]) } });
}

export async function listLoginLinks(
  actorId: string,
  wanted: LoginLinksTab | null,
  db: PrismaClient = prisma,
): Promise<{ tabs: LoginLinksTab[]; tab: LoginLinksTab; rows: LoginLinkRow[] }> {
  const { tabs, excludesStaff } = await access(actorId, db);
  const tab = wanted ?? tabs[0];
  if (!tabs.includes(tab)) throw aerr("notAuthorized");

  const users = await db.user.findMany({ where: { deletedAt: null, ...inTab(tab) }, select: SELECT, orderBy: { nameAsInId: "asc" } });
  const ids = users.map((u) => u.id);
  const [staff, owners, links, sends, entered] = await Promise.all([
    db.muddakirStaff.findMany({ where: { userId: { in: ids }, endedAt: null }, select: { userId: true } }),
    db.user.findMany({ where: { email: { in: users.flatMap((u) => (u.phone ? emailVariants(u.phone) : [])) } }, select: { id: true, email: true } }),
    db.activationLink.findMany({ where: { userId: { in: ids } }, select: { userId: true, usedAt: true, expiresAt: true } }),
    db.event.findMany({ where: { type: LOGIN_LINK_SENT, subjectId: { in: ids } }, orderBy: { createdAt: "asc" }, select: { subjectId: true, actorId: true, createdAt: true } }),
    signedIn(users.flatMap((u) => (u.authId ? [u.authId] : [])), db),
  ]);
  const senders = new Map(
    (await db.user.findMany({ where: { id: { in: sends.flatMap((s) => (s.actorId ? [s.actorId] : [])) } }, select: { id: true, nameAsInId: true } })).map((u) => [u.id, u.nameAsInId]),
  );
  const staffIds = new Set(staff.map((s) => s.userId));
  const lastSend = new Map(sends.map((s) => [s.subjectId, s]));
  const now = new Date();

  const rows = users.map((u): LoginLinkRow => {
    const mine = links.filter((l) => l.userId === u.id);
    const variants = u.phone ? emailVariants(u.phone) : [];
    const sent = lastSend.get(u.id);
    const live = mine.some((l) => !l.usedAt && l.expiresAt > now);
    const activated = mine.some((l) => l.usedAt);
    const status: LoginStatus = u.authId && entered.has(u.authId) ? "ENTERED" : sent ? "SENT" : "NOT_SENT";
    return {
      userId: u.id,
      name: u.nameAsInId,
      phone: u.phone,
      status,
      block: blockOf(u, { tab, excludesStaff, staff: jobRoles(u.roles).length > 0 || staffIds.has(u.id), taken: owners.some((o) => o.id !== u.id && variants.includes(o.email!)) }),
      sentAt: sent?.createdAt.toISOString() ?? null,
      sentBy: (sent?.actorId && senders.get(sent.actorId)) || null,
      expired: status === "SENT" && !live && !activated,
      activated: status !== "ENTERED" && activated,
    };
  });
  return { tabs, tab, rows };
}

/** الهدف ضمن نطاق صاحب الإجراء، وإلّا ٤٠٣. */
async function targetFor(actorId: string, tab: LoginLinksTab, userId: string, db: PrismaClient) {
  const { tabs, excludesStaff } = await access(actorId, db);
  if (!tabs.includes(tab)) throw aerr("notAuthorized");
  const user = await db.user.findFirst({ where: { id: userId, deletedAt: null, ...inTab(tab) }, select: SELECT });
  if (!user) throw aerr("notAuthorized");
  const staff = jobRoles(user.roles).length > 0 || (await activeStaffRoles(db, userId)).length > 0;
  if (staff && excludesStaff) throw aerr("loginLinkStaffAccount");
  return { user, staff, excludesStaff };
}

/**
 * رسالةٌ جاهزة لصاحب الحساب. يُعاد الرابط القائم إن بقي صالحاً (فلا يَبطل ما أُرسل بضغطةٍ ثانية)،
 * وfresh يصدر جديداً ويُبطل القديم. يُسجَّل من أرسل ولمن ومتى — بلا الرابط.
 */
export async function sendLoginLink(
  actorId: string,
  args: { tab: LoginLinksTab; userId: string; fresh?: boolean },
  db: PrismaClient = prisma,
  provider: AuthProvider = defaultAuthProvider,
): Promise<{ message: string; whatsapp: string }> {
  const { user, staff, excludesStaff } = await targetFor(actorId, args.tab, args.userId, db);
  const block = blockOf(user, { tab: args.tab, staff, excludesStaff, taken: false }); // المحجوز يكشفه ensureLogin
  if (block === "UNDER_13") throw aerr("noLoginUnderThirteen");
  if (block === "NO_BIRTHDATE") throw verr("loginLinkNeedsBirthDate");
  if (block === "BAD_PHONE") throw verr("phoneInvalidForAccount");
  await ensureLogin(user.id, db, provider);

  const live = args.fresh
    ? null
    : await db.activationLink.findFirst({ where: { userId: user.id, usedAt: null, expiresAt: { gt: new Date(Date.now() + 86_400_000) } }, orderBy: { createdAt: "desc" } });
  const url = live ? activationUrl(live.token) : await createActivationLink(db, { userId: user.id, actorId, purpose: ActivationPurpose.ACTIVATE });
  const { expiresAt } = live ?? (await db.activationLink.findFirstOrThrow({ where: { userId: user.id, usedAt: null }, orderBy: { createdAt: "desc" }, select: { expiresAt: true } }));
  await emitEvent(db, { type: LOGIN_LINK_SENT, subjectType: "User", subjectId: user.id, actorId, payload: { tab: args.tab, newLink: !live } });

  const wa = phoneForWhatsapp(user.phone!)!;
  const lastDay = new Date(expiresAt.getTime() + 3 * 3_600_000).toISOString().slice(0, 10); // بتوقيت مكّة
  const message = fill(loginMessage, {
    name: user.nameAsInId,
    url,
    until: `${weekday(lastDay, "ar")} ${hijriDayMonth(lastDay, "ar")}`,
    site: new URL("/login", url).href,
    phone: wa.startsWith("966") ? `0${wa.slice(3)}` : `+${wa}`,
  });
  return { message, whatsapp: `https://wa.me/${wa}?text=${encodeURIComponent(message)}` };
}

/** تصحيح ما يمنع الإرسال: الجوال، وتاريخ الميلاد إن كان ناقصاً (المسجَّل لا يُغيَّر من هنا، فبه يُمنع من دون ١٣). */
export async function fixLoginData(
  actorId: string,
  args: { tab: LoginLinksTab; userId: string; phone?: string; birthDate?: string },
  db: PrismaClient = prisma,
  provider: AuthProvider = defaultAuthProvider,
): Promise<void> {
  const { user } = await targetFor(actorId, args.tab, args.userId, db);
  const phone = args.phone?.trim();
  if (phone && !phoneForWhatsapp(phone)) throw verr("phoneInvalidForAccount");
  let birthDate: Date | undefined;
  if (args.birthDate) {
    if (user.birthDate) throw verr("birthDateAlreadySet");
    birthDate = new Date(`${args.birthDate}T00:00:00Z`);
    const age = computeAge(birthDate, new Date());
    if (!(age >= 3 && age <= 110)) throw verr("invalidBirthDate");
  }
  await updateUserData(actorId, user.id, { ...(phone && phone !== user.phone ? { phone } : {}), birthDate }, db, provider);
}
