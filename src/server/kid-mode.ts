import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { Role, type KidDevice, type PrismaClient } from "@prisma/client";

import { KID_COOKIE } from "@/lib/kid-cookie";
import { makkahDayDate } from "@/lib/makkah-day";
import { prisma } from "@/lib/prisma";
import { requireAuth, type Actor } from "./auth";
import { aerr, authErr, verr } from "./errors";

// وضع الطالب (بند ١٤) وربط جهازه (بند ١٥): جلسةٌ لا تحمل إلّا الطالب.
// MODE: متصفّح وليّ الأمر، تُرفع منه جلسته وتُحفظ مختومةً بمفتاحٍ من رمز الجهاز، وتعود برمز الخروج.
// LINKED: جهاز الابن، يُربط برابطٍ لمرّةٍ واحدة، ويفصله وليّ الأمر.

export type KidKind = "MODE" | "LINKED";
const LINK_MINUTES = 15, TRIES = 5, LOCK_MINUTES = 15;
const COOKIE_DAYS = 400;
const minutes = (from: Date, n: number) => new Date(from.getTime() + n * 60_000);
const sha = (x: string) => createHash("sha256").update(x).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

const ATTRS = "Path=/; HttpOnly; Secure; SameSite=Lax";
export const kidCookie = (token: string) => `${KID_COOKIE}=${token}; ${ATTRS}; Max-Age=${COOKIE_DAYS * 86_400}`;
export const clearKidCookie = () => `${KID_COOKIE}=; ${ATTRS}; Max-Age=0`;
export function kidToken(req: Request): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === KID_COOKIE) return v.join("=") || null;
  }
  return null;
}

// ── الختم: لا يُفتح إلّا بالرمز الذي في المتصفّح ──
const sealKey = (token: string) => Buffer.from(hkdfSync("sha256", token, "", "kid-session", 32));
function seal(token: string, value: string): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", sealKey(token), iv);
  const body = Buffer.concat([c.update(value, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
function unseal(token: string, sealed: string): string {
  const b = Buffer.from(sealed, "base64"), d = createDecipheriv("aes-256-gcm", sealKey(token), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}

// ── الرمز من أربعة أرقام ──
const hashCode = (code: string, salt = randomBytes(16).toString("hex")) => `${salt}:${scryptSync(code, salt, 32).toString("hex")}`;

async function setCode(subjectId: string, code: unknown, db: PrismaClient): Promise<void> {
  if (typeof code !== "string" || !/^\d{4}$/.test(code)) throw verr("kidCodeShape");
  const data = { hash: hashCode(code), failed: 0, lockedUntil: null };
  await db.kidCode.upsert({ where: { subjectId }, create: { subjectId, ...data }, update: data });
}

/** خمس محاولاتٍ ثمّ ربع ساعة. تُعدّ المحاولة قبل الفحص ويُؤخذ ترتيبها، فلا يُتجاوز الحدّ بطلباتٍ متزامنة. */
async function checkCode(subjectId: string, code: unknown, db: PrismaClient, now: Date): Promise<void> {
  await db.kidCode.updateMany({ where: { subjectId, lockedUntil: { lte: now } }, data: { failed: 0, lockedUntil: null } });
  const [row] = await db.kidCode.updateManyAndReturn({ where: { subjectId, lockedUntil: null }, data: { failed: { increment: 1 } } });
  if (!row) throw verr((await db.kidCode.count({ where: { subjectId } })) ? "kidCodeLocked" : "kidNoCode");
  const given = hashCode(typeof code === "string" ? code : "", row.hash.split(":")[0]);
  if (row.failed <= TRIES && timingSafeEqual(Buffer.from(given), Buffer.from(row.hash))) {
    await db.kidCode.update({ where: { subjectId }, data: { failed: 0 } });
    return;
  }
  if (row.failed < TRIES) throw verr("kidCodeWrong");
  await db.kidCode.updateMany({ where: { subjectId, lockedUntil: null }, data: { lockedUntil: minutes(now, LOCK_MINUTES) } });
  throw verr("kidCodeLocked");
}

// ── وليّ الأمر ──
export async function assertMyChild(actor: Actor, studentId: unknown, db: PrismaClient): Promise<string> {
  if (actor.impersonating) throw aerr("kidOwnAccountOnly");
  const link = typeof studentId === "string" && await db.guardianLink.findFirst({
    where: { guardianId: actor.id, studentId, status: { not: "UNLINKED" }, student: { deletedAt: null } }, select: { id: true },
  });
  if (!link) throw aerr("notAuthorized");
  return studentId;
}
const codeFor = async (subjectId: string, code: unknown, db: PrismaClient) => {
  if (code) await setCode(subjectId, code, db);
  else if (!(await db.kidCode.findUnique({ where: { subjectId }, select: { subjectId: true } }))) throw verr("kidCodeShape");
};

/** يبدأ وضع الطالب في متصفّح وليّ الأمر. `session` جلسته، تُعاد له عند الخروج. */
export async function enterKidMode(actor: Actor, b: { studentId?: unknown; code?: unknown; session?: unknown; label: string }, db: PrismaClient = prisma): Promise<string> {
  const studentId = await assertMyChild(actor, b.studentId, db);
  const s = b.session as { access_token?: unknown; refresh_token?: unknown } | null | undefined;
  if (typeof s?.access_token !== "string" || typeof s.refresh_token !== "string" || s.access_token.length + s.refresh_token.length > 8000) throw verr("kidStartFailed");
  await codeFor(actor.id, b.code, db);
  const token = newToken();
  await db.$transaction(async (tx) => {
    const device = await tx.kidDevice.create({ data: {
      tokenHash: sha(token), kind: "MODE", label: b.label, activeStudentId: studentId,
      sealed: seal(token, JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token })),
    } });
    await tx.kidDeviceChild.create({ data: { deviceId: device.id, studentId, guardianId: actor.id } });
  });
  return token;
}

/** رابطٌ لمرّةٍ واحدة يربط جهازاً بالابن. */
export async function createKidLink(actor: Actor, b: { studentId?: unknown; code?: unknown }, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ token: string; expiresAt: string }> {
  const studentId = await assertMyChild(actor, b.studentId, db);
  await codeFor(studentId, b.code, db);
  const token = newToken(), expiresAt = minutes(now, LINK_MINUTES);
  await db.kidLink.create({ data: { tokenHash: sha(token), guardianId: actor.id, studentId, expiresAt } });
  return { token, expiresAt: expiresAt.toISOString() };
}

/** يفصل الجهاز عن أبناء وليّ الأمر هذا، وعن كلّ شيءٍ إن لم يبق فيه ابن. */
export async function endKidDevice(actor: Actor, deviceId: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  if (actor.impersonating) throw aerr("kidOwnAccountOnly");
  if (typeof deviceId !== "string") throw aerr("notAuthorized");
  const { count } = await db.kidDeviceChild.updateMany({ where: { deviceId, guardianId: actor.id, endedAt: null }, data: { endedAt: now } });
  if (!count) throw aerr("notAuthorized");
  if (!(await db.kidDeviceChild.count({ where: { deviceId, endedAt: null } }))) await db.kidDevice.update({ where: { id: deviceId }, data: { endedAt: now, sealed: null } });
}

export interface KidOverview {
  hasCode: boolean;
  children: { studentId: string; hasCode: boolean; reviews: { surah: number; ayah: number; word: number; on: string }[] }[];
  devices: { id: string; kind: KidKind; label: string; since: string; lastUsedAt: string; children: { studentId: string; name: string; lastUsedAt: string | null }[] }[];
}

/** ما يراه وليّ الأمر: الأجهزة وآخر استعمالها، وما راجعه كلّ ابنٍ بنفسه. */
export async function kidOverview(guardianId: string, db: PrismaClient = prisma): Promise<KidOverview> {
  const kids = await db.student.findMany({
    where: { deletedAt: null, guardians: { some: { guardianId, status: { not: "UNLINKED" } } } }, select: { id: true, userId: true, user: { select: { nameAsInId: true } } },
  });
  const ids = kids.map((k) => k.id), name = new Map(kids.map((k) => [k.id, k.user.nameAsInId]));
  const [codes, links, reviews] = await Promise.all([
    db.kidCode.findMany({ where: { subjectId: { in: [guardianId, ...ids] } }, select: { subjectId: true } }),
    db.kidDeviceChild.findMany({ where: { guardianId, studentId: { in: ids }, endedAt: null } }),
    Promise.all(kids.map((k) => db.mushafReview.findMany({ where: { studentId: k.id, reviewedBy: k.userId }, orderBy: { reviewedAt: "desc" }, take: 10 }))),
  ]);
  const devices = await db.kidDevice.findMany({ where: { id: { in: links.map((l) => l.deviceId) }, endedAt: null }, orderBy: { lastUsedAt: "desc" } });
  const has = new Set(codes.map((x) => x.subjectId));
  return {
    hasCode: has.has(guardianId),
    children: kids.map((k, i) => ({ studentId: k.id, hasCode: has.has(k.id), reviews: reviews[i]!.map((r) => ({ surah: r.surah, ayah: r.ayah, word: r.word, on: makkahDayDate(r.reviewedAt) })) })),
    devices: devices.map((d) => ({
      id: d.id, kind: d.kind as KidKind, label: d.label, since: d.createdAt.toISOString(), lastUsedAt: d.lastUsedAt.toISOString(),
      children: links.filter((l) => l.deviceId === d.id).map((l) => ({ studentId: l.studentId, name: name.get(l.studentId) ?? "—", lastUsedAt: l.lastUsedAt?.toISOString() ?? null })),
    })),
  };
}

// ── الجهاز ──
export interface KidChild { studentId: string; userId: string; name: string; guardianId: string }
export interface KidSession { device: KidDevice; children: KidChild[]; active: KidChild | null }

/** جلسة الجهاز كما هي الآن: من فُصل، أو فُكّ ربط وليّه بابنه، تنتهي فوراً. */
export async function kidSession(token: string, db: PrismaClient = prisma): Promise<KidSession> {
  const device = await db.kidDevice.findUnique({ where: { tokenHash: sha(token) } });
  if (!device || device.endedAt) throw authErr("kidDeviceEnded");
  const rows = await db.kidDeviceChild.findMany({ where: { deviceId: device.id, endedAt: null }, orderBy: { linkedAt: "asc" } });
  const students = await db.student.findMany({
    where: { id: { in: rows.map((r) => r.studentId) }, deletedAt: null },
    select: { id: true, userId: true, user: { select: { nameAsInId: true } }, guardians: { where: { status: { not: "UNLINKED" } }, select: { guardianId: true } } },
  });
  const children = rows.flatMap((r) => {
    const s = students.find((x) => x.id === r.studentId && x.guardians.some((g) => g.guardianId === r.guardianId));
    return s ? [{ studentId: s.id, userId: s.userId, name: s.user.nameAsInId, guardianId: r.guardianId }] : [];
  });
  if (!children.length) throw authErr("kidDeviceEnded");
  // ابنٌ واحد يُفتح مباشرةً، والأكثر برمز كلٍّ منهم.
  return { device, children, active: children.length === 1 ? children[0]! : children.find((x) => x.studentId === device.activeStudentId) ?? null };
}

/** هويّة الطالب وحدها: من الجهاز إن كان في وضع الطالب، وإلّا من حسابه المعتاد. */
export async function requireKidOrAuth(req: Request, db: PrismaClient = prisma): Promise<Actor> {
  const token = kidToken(req);
  if (!token) return requireAuth(req, db);
  const { active } = await kidSession(token, db);
  if (!active) throw authErr("kidPickChild");
  return { id: active.userId, roles: [Role.STUDENT], realActorId: active.userId, impersonating: false, previewMode: false };
}

export async function touchKid(s: KidSession, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  await db.kidDevice.update({ where: { id: s.device.id }, data: { lastUsedAt: now } });
  if (s.active) await db.kidDeviceChild.updateMany({ where: { deviceId: s.device.id, studentId: s.active.studentId }, data: { lastUsedAt: now } });
}

/** يفتح شاشة أحد الأبناء على الجهاز برمزه. */
export async function openKid(token: string, b: { studentId?: unknown; code?: unknown }, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  const { device, children } = await kidSession(token, db);
  const child = children.find((x) => x.studentId === b.studentId);
  if (!child) throw aerr("notAuthorized");
  await checkCode(child.studentId, b.code, db, now);
  await db.kidDevice.update({ where: { id: device.id }, data: { activeStudentId: child.studentId } });
}
export async function closeKid(token: string, db: PrismaClient = prisma): Promise<void> {
  const { device } = await kidSession(token, db);
  await db.kidDevice.update({ where: { id: device.id }, data: { activeStudentId: null } });
}

/** الخروج من وضع الطالب برمز وليّ الأمر: يعيد جلسته ويُنهي الجهاز. */
export async function exitKidMode(token: string, code: unknown, db: PrismaClient = prisma, now: Date = new Date()): Promise<{ access_token: string; refresh_token: string }> {
  const { device, children } = await kidSession(token, db);
  if (device.kind !== "MODE" || !device.sealed) throw aerr("notAuthorized");
  await checkCode(children[0]!.guardianId, code, db, now);
  const session = JSON.parse(unseal(token, device.sealed)) as { access_token: string; refresh_token: string };
  await db.$transaction([
    db.kidDevice.update({ where: { id: device.id }, data: { endedAt: now, sealed: null } }),
    db.kidDeviceChild.updateMany({ where: { deviceId: device.id, endedAt: null }, data: { endedAt: now } }),
  ]);
  return session;
}

/** يربط الجهاز برابطٍ لم يُستعمل. ومن كان مربوطاً يُضاف إليه الابن. يعيد رمز الجهاز. */
export async function joinKid(link: unknown, current: string | null, label: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<string> {
  const had = current ? await kidSession(current, db).catch(() => null) : null;
  if (had?.device.kind === "MODE") throw verr("kidLeaveFirst");
  if (typeof link !== "string") throw verr("kidLinkInvalid");
  const tokenHash = sha(link);
  return db.$transaction(async (tx) => {
    const { count } = await tx.kidLink.updateMany({ where: { tokenHash, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
    if (!count) throw verr("kidLinkInvalid");
    const { studentId, guardianId } = await tx.kidLink.findUniqueOrThrow({ where: { tokenHash } });
    if (!(await tx.guardianLink.findFirst({ where: { guardianId, studentId, status: { not: "UNLINKED" } }, select: { id: true } }))) throw verr("kidLinkInvalid");
    const token = had ? current! : newToken();
    const device = had?.device ?? (await tx.kidDevice.create({ data: { tokenHash: sha(token), kind: "LINKED", label } }));
    await tx.kidDeviceChild.upsert({
      where: { deviceId_studentId: { deviceId: device.id, studentId } },
      create: { deviceId: device.id, studentId, guardianId, linkedAt: now }, update: { guardianId, linkedAt: now, endedAt: null },
    });
    await tx.kidDevice.update({ where: { id: device.id }, data: { activeStudentId: studentId } });
    return token;
  });
}

export function deviceLabel(req: Request): string {
  const ua = req.headers.get("user-agent") ?? "";
  return /iPad/.test(ua) ? "iPad" : /iPhone/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Macintosh/.test(ua) ? "Mac" : "—";
}
