import { readFileSync } from "node:fs";
import { Prisma, Role, type PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { BRAND_ASSET_KEYS, getBrandAsset } from "@/lib/brand-assets";
import { listBrandAssets, readOverrides, replaceBrandAsset, restoreBrandAsset } from "../brand-assets";
import { AuthorizationError } from "../errors";
import { createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (f: unknown) => f }));
const upload = vi.hoisted(() => vi.fn());
vi.mock("../storage", () => ({ uploadPublicAsset: upload }));

const URL1 = "https://demo.supabase.co/storage/v1/object/public/brand/a.webp";
const file = (p: string) => readFileSync(`public/${p}`);
const actor = async (...roles: Role[]) => ({ id: (await createUser(prisma, { roles })).id, roles });

beforeEach(async () => { await resetDb(); await prisma.brandAsset.deleteMany(); upload.mockReset().mockResolvedValue(URL1); });
afterAll(() => prisma.$disconnect());

describe("صور المنصّة", () => {
  it("لغير المشرف العام: 403 في القراءة والاستبدال والإعادة، ولا يُرفع شيء", async () => {
    for (const role of [Role.CIRCLE_MANAGER, Role.TECH_ADMIN, Role.TEACHER, Role.GUARDIAN, Role.STUDENT]) {
      const a = await actor(role);
      await expect(listBrandAssets(a)).rejects.toBeInstanceOf(AuthorizationError);
      await expect(replaceBrandAsset(a, "journey.pin", file("brand/journey/pin.webp"))).rejects.toBeInstanceOf(AuthorizationError);
      await expect(restoreBrandAsset(a, "journey.pin")).rejects.toBeInstanceOf(AuthorizationError);
    }
    expect(upload).not.toHaveBeenCalled();
  });

  it("الاستبدال ثمّ الإعادة، وكلاهما في سجلّ التدقيق", async () => {
    const a = await actor(Role.SUPER_ADMIN);
    expect(await replaceBrandAsset(a, "journey.pin", file("brand/journey/pin.webp"))).toEqual({ opaque: false });
    expect((await readOverrides())["journey.pin"]).toEqual({ src: URL1, width: 256, height: 256 });
    const rows = await listBrandAssets(a);
    expect(rows).toHaveLength(BRAND_ASSET_KEYS.length);
    expect(rows.filter((r) => r.replaced).map((r) => r.key)).toEqual(["journey.pin"]);
    await restoreBrandAsset(a, "journey.pin");
    await restoreBrandAsset(a, "journey.pin"); // لا أثر لإعادة ما أُعيد
    expect(await readOverrides()).toEqual({});
    const log = await prisma.auditLog.findMany({ where: { entity: "BrandAsset" }, orderBy: { at: "asc" } });
    const orig = getBrandAsset("journey.pin").src;
    expect(log.map((l) => [l.actorId, l.entityId, JSON.parse(l.label!)])).toEqual([[a.id, "journey.pin", { from: orig, to: URL1 }], [a.id, "journey.pin", { from: URL1, to: orig }]]);
  });

  it("تنبيهٌ لما ليس شفّافاً، ورفضُ النسبة والنوع والحجم والمفتاح", async () => {
    const a = await actor(Role.SUPER_ADMIN);
    expect(await replaceBrandAsset(a, "badge.khatm", file("icons/icon-512.png"))).toEqual({ opaque: true });
    upload.mockClear();
    await expect(replaceBrandAsset(a, "section.market", file("icons/icon-512.png"))).rejects.toThrow();
    await expect(replaceBrandAsset(a, "badge.khatm", Buffer.from("<svg/>"))).rejects.toThrow();
    await expect(replaceBrandAsset(a, "badge.khatm", Buffer.concat([file("icons/icon-512.png"), Buffer.alloc(2 * 1024 * 1024)]))).rejects.toThrow();
    await expect(replaceBrandAsset(a, "__proto__", file("icons/icon-512.png"))).rejects.toThrow();
    expect(upload).not.toHaveBeenCalled();
  });

  it("قبل إنشاء الجدول: الأصليّة بلا خطأ، والاستبدال برسالةٍ لا برفع", async () => {
    const gone = () => Promise.reject(new Prisma.PrismaClientKnownRequestError("missing", { code: "P2021", clientVersion: "x" }));
    const db = { brandAsset: { findMany: gone, findUnique: gone } } as unknown as PrismaClient;
    const a = { id: "x", roles: [Role.SUPER_ADMIN] };
    expect(await readOverrides(db)).toEqual({});
    expect((await listBrandAssets(a, db)).some((r) => r.replaced)).toBe(false);
    await expect(restoreBrandAsset(a, "journey.pin", db)).resolves.toBeUndefined();
    await expect(replaceBrandAsset(a, "journey.pin", file("brand/journey/pin.webp"), db)).rejects.toThrow();
    expect(upload).not.toHaveBeenCalled();
  });

  it("الجدول للخادم وحده: RLS مفعّلة بلا سياسة", async () => {
    const [t] = await prisma.$queryRaw<{ rls: boolean; policies: bigint }[]>`SELECT c.relrowsecurity AS rls, (SELECT count(*) FROM pg_policies p WHERE p.tablename = 'BrandAsset') AS policies FROM pg_class c WHERE c.relname = 'BrandAsset'`;
    expect([t!.rls, Number(t!.policies)]).toEqual([true, 0]);
  });
});
