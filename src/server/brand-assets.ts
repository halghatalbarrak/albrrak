import { Prisma, Role, type PrismaClient } from "@prisma/client";
import { revalidateTag, unstable_cache } from "next/cache";

import { BRAND_ASSETS, BRAND_ASSET_KEYS, fitsAsset, getBrandAsset, isBrandAssetKey, type BrandAssetKey, type BrandImage, type BrandOverrides } from "@/lib/brand-assets";
import { readImageInfo } from "@/lib/image-info";
import { prisma } from "@/lib/prisma";
import { aerr, verr } from "./errors";
import { uploadPublicAsset } from "./storage";

// صور المنصّة: الأصليّة في public/brand، وما تستبدله الإدارة في BrandAsset ومخزن brand.
const TAG = "brand-assets", ENTITY = "BrandAsset";
const MAX_BYTES = 2 * 1024 * 1024;
const WAIT_MS = 1500;
interface Actor { id: string; roles: Role[]; }

/** الجدول لم يُنشأ بعد: ترحيله ينتظر الإذن. */
const noTable = (e: unknown): boolean => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021";

export async function readOverrides(db: PrismaClient = prisma): Promise<BrandOverrides> {
  const rows = await db.brandAsset.findMany().catch((e: unknown) => { if (noTable(e)) return []; throw e; });
  return Object.fromEntries(rows.filter((r) => isBrandAssetKey(r.key)).map((r) => [r.key, { src: r.url, width: r.width, height: r.height }]));
}

const cached = unstable_cache(() => readOverrides(), [TAG], { tags: [TAG], revalidate: 600 });

/** لتخطيط الموقع: كلّ الصفحات تمرّ به، فلا تعطّلها قاعدةٌ متوقّفة أو بطيئة، وتظهر الأصليّة. */
export async function brandOverrides(): Promise<BrandOverrides> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<BrandOverrides>((ok) => { timer = setTimeout(() => ok({}), WAIT_MS); });
  try {
    return await Promise.race([cached().catch(() => ({})), late]);
  } finally {
    clearTimeout(timer);
  }
}

export interface BrandAssetRow extends BrandImage { key: BrandAssetKey; replaced: boolean; needWidth: number; needHeight: number }

const assertAdmin = (actor: Actor): void => { if (!actor.roles.includes(Role.SUPER_ADMIN)) throw aerr("notAuthorizedGeneric"); };

export async function listBrandAssets(actor: Actor, db: PrismaClient = prisma): Promise<BrandAssetRow[]> {
  assertAdmin(actor);
  const overrides = await readOverrides(db);
  return BRAND_ASSET_KEYS.map((key) => ({ key, ...getBrandAsset(key, overrides), replaced: key in overrides, needWidth: BRAND_ASSETS[key].width, needHeight: BRAND_ASSETS[key].height }));
}

const audit = (key: string, actorId: string, from: string, to: string) => ({ data: { action: "UPDATE", entity: ENTITY, entityId: key, actorId, label: JSON.stringify({ from, to }) } });

/** يستبدل صورة. `opaque`: المكان يحتاج خلفيّةً شفّافة وليست كذلك — تنبيهٌ لا منع. */
export async function replaceBrandAsset(actor: Actor, key: unknown, file: Buffer, db: PrismaClient = prisma): Promise<{ opaque: boolean }> {
  assertAdmin(actor);
  if (!isBrandAssetKey(key)) throw verr("invalidInput");
  if (file.length > MAX_BYTES) throw verr("imageTooBig");
  const info = readImageInfo(file);
  if (!info) throw verr("imageTypeUnsupported");
  if (!fitsAsset(key, info.width, info.height)) throw verr("brandImageRatio");
  const before = await db.brandAsset.findUnique({ where: { key } }).catch((e: unknown) => { throw noTable(e) ? verr("brandImagesNotReady") : e; });
  const url = await uploadPublicAsset(file, { contentType: info.type, ext: info.ext, bucket: "brand" });
  const data = { url, width: info.width, height: info.height, updatedById: actor.id };
  await db.$transaction([
    db.brandAsset.upsert({ where: { key }, update: data, create: { key, ...data } }),
    db.auditLog.create(audit(key, actor.id, before?.url ?? getBrandAsset(key).src, url)),
  ]);
  revalidateTag(TAG);
  return { opaque: BRAND_ASSETS[key].shape === "square" && !info.alpha };
}

/** يعيد الأصليّة. الملفّ المرفوع يبقى في المخزن، ورابطه في سجلّ التدقيق. */
export async function restoreBrandAsset(actor: Actor, key: unknown, db: PrismaClient = prisma): Promise<void> {
  assertAdmin(actor);
  if (!isBrandAssetKey(key)) throw verr("invalidInput");
  const before = await db.brandAsset.findUnique({ where: { key } }).catch((e: unknown) => { if (noTable(e)) return null; throw e; });
  if (!before) return;
  await db.$transaction([
    db.brandAsset.delete({ where: { key } }),
    db.auditLog.create(audit(key, actor.id, before.url, getBrandAsset(key).src)),
  ]);
  revalidateTag(TAG);
}
