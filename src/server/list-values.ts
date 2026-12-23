import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { verr } from "./errors";

// إدارة القوائم المرجعية (الجنسية/المرحلة/صفة القرابة) من شاشة المدير:
// إضافة قيمة، وتعطيلها (لا حذف — القيمة قد ترتبط بقيودٍ سابقة). الجدول بلا شاشة = ثابتٌ بخطوات أكثر.

const TABLE_KINDS = ["nationality", "schoolStage", "guardianRelation"] as const;
/** قوائم بيانات الطالب (§٧): جدولٌ واحد ReferenceValue. */
export const PROFILE_KINDS = ["idType", "familyStatus", "entityType"] as const;
export const LIST_KINDS = [...TABLE_KINDS, ...PROFILE_KINDS] as const;
export type ListKind = (typeof LIST_KINDS)[number];
type TableKind = (typeof TABLE_KINDS)[number];
export type ProfileKind = (typeof PROFILE_KINDS)[number];

export interface ListItem {
  id: string;
  nameAr: string;
  ordinal: number;
  isActive: boolean;
}
export interface AllLists {
  nationalities: ListItem[];
  schoolStages: ListItem[];
  guardianRelations: ListItem[];
  /** null قبل تشغيل ترحيل «student_profile». */
  profile: Record<ProfileKind, ListItem[]> | null;
}

const SELECT = { id: true, nameAr: true, ordinal: true, isActive: true } as const;
const ORDER = [{ ordinal: "asc" }, { nameAr: "asc" }] as const;

export function isListKind(v: unknown): v is ListKind {
  return typeof v === "string" && (LIST_KINDS as readonly string[]).includes(v);
}
const isProfileKind = (k: ListKind): k is ProfileKind => (PROFILE_KINDS as readonly string[]).includes(k);

// ─────────── جدول ReferenceValue وأعمدة Student الثلاثة ───────────
// يُضافان بترحيلٍ يشغّله المدير؛ فإلى أن يُشغَّل تعمل الشاشات بلا هذه الحقول.

let profileKnown = false;

export async function hasStudentProfile(db: PrismaClient = prisma): Promise<boolean> {
  if (profileKnown) return true; // لا يُحذف جدولٌ في هذا المشروع؛ والغياب وحده يُعاد فحصه
  const [row] = await db.$queryRaw<{ ok: boolean }[]>`
    SELECT to_regclass(quote_ident(current_schema()) || '."ReferenceValue"') IS NOT NULL AS ok`;
  profileKnown = row?.ok ?? false;
  return profileKnown;
}

export async function listProfileValues(db: PrismaClient = prisma): Promise<Record<ProfileKind, ListItem[]> | null> {
  if (!(await hasStudentProfile(db))) return null;
  const rows = await db.$queryRaw<(ListItem & { kind: ProfileKind })[]>`
    SELECT "id", "kind", "nameAr", "ordinal", "isActive" FROM "ReferenceValue" ORDER BY "ordinal", "nameAr"`;
  const of = (kind: ProfileKind): ListItem[] =>
    rows.filter((r) => r.kind === kind).map(({ id, nameAr, ordinal, isActive }) => ({ id, nameAr, ordinal, isActive }));
  return { idType: of("idType"), familyStatus: of("familyStatus"), entityType: of("entityType") };
}

// المندوبات الثلاثة تتشارك شكل العمليات التي نستعملها؛ نوعٌ بنيويّ أدنى يوحّدها
// (Prisma لا يوحّد المندوبات المتّحدة تلقائيًّا — هذا الالتفاف القياسيّ لذلك).
interface RefDelegate {
  findFirst(a: {
    orderBy: { ordinal: "desc" };
    select: { ordinal: true };
  }): Promise<{ ordinal: number } | null>;
  create(a: { data: { nameAr: string; ordinal: number }; select: typeof SELECT }): Promise<ListItem>;
  update(a: {
    where: { id: string };
    data: { isActive: boolean };
    select: typeof SELECT;
  }): Promise<ListItem>;
}

/** يوحّد الوصول إلى المندوب (delegate) الصحيح حسب نوع القائمة. */
function delegate(db: PrismaClient, kind: TableKind): RefDelegate {
  switch (kind) {
    case "nationality":
      return db.nationality as unknown as RefDelegate;
    case "schoolStage":
      return db.schoolStage as unknown as RefDelegate;
    case "guardianRelation":
      return db.guardianRelation as unknown as RefDelegate;
  }
}

/** كل القيم (بما فيها المعطَّلة) — لعرضها في شاشة المدير. */
export async function listAllReferenceValues(
  db: PrismaClient = prisma,
): Promise<AllLists> {
  const [nationalities, schoolStages, guardianRelations, profile] = await Promise.all([
    db.nationality.findMany({ select: SELECT, orderBy: [...ORDER] }),
    db.schoolStage.findMany({ select: SELECT, orderBy: [...ORDER] }),
    db.guardianRelation.findMany({ select: SELECT, orderBy: [...ORDER] }),
    listProfileValues(db),
  ]);
  return { nationalities, schoolStages, guardianRelations, profile };
}

/** إضافة قيمة جديدة — ترتيبها بعد الأخيرة. الاسم المكرّر ⟵ ValidationError (لا 500). */
export async function addReferenceValue(
  args: { kind: ListKind; nameAr: string },
  db: PrismaClient = prisma,
): Promise<ListItem> {
  const nameAr = args.nameAr.trim();
  if (!nameAr) throw verr("nameRequired");

  if (isProfileKind(args.kind)) {
    if (!(await hasStudentProfile(db))) throw verr("unknownListKind");
    const rows = await db.$queryRaw<ListItem[]>`
      INSERT INTO "ReferenceValue" ("id", "kind", "nameAr", "ordinal")
      SELECT ${randomUUID()}, ${args.kind}, ${nameAr}, coalesce(max("ordinal"), 0) + 1 FROM "ReferenceValue" WHERE "kind" = ${args.kind}
      ON CONFLICT ("kind", "nameAr") DO NOTHING
      RETURNING "id", "nameAr", "ordinal", "isActive"`;
    if (!rows[0]) throw verr("listValueExists");
    return rows[0];
  }

  const d = delegate(db, args.kind);
  const last = await d.findFirst({ orderBy: { ordinal: "desc" }, select: { ordinal: true } });
  const ordinal = (last?.ordinal ?? 0) + 1;

  try {
    return await d.create({ data: { nameAr, ordinal }, select: SELECT });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw verr("listValueExists");
    }
    throw e;
  }
}

/** تعطيل/تفعيل قيمة (لا حذف). */
export async function setReferenceValueActive(
  args: { kind: ListKind; id: string; isActive: boolean },
  db: PrismaClient = prisma,
): Promise<ListItem> {
  if (isProfileKind(args.kind)) {
    if (!(await hasStudentProfile(db))) throw verr("unknownListKind");
    const rows = await db.$queryRaw<ListItem[]>`
      UPDATE "ReferenceValue" SET "isActive" = ${args.isActive} WHERE "id" = ${args.id} AND "kind" = ${args.kind}
      RETURNING "id", "nameAr", "ordinal", "isActive"`;
    if (!rows[0]) throw verr("listValueNotFound");
    return rows[0];
  }

  const d = delegate(db, args.kind);
  try {
    return await d.update({
      where: { id: args.id },
      data: { isActive: args.isActive },
      select: SELECT,
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") {
      throw verr("listValueNotFound");
    }
    throw e;
  }
}
