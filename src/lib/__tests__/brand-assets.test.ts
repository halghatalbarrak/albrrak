import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { BadgeConditionKind } from "@prisma/client";
import { describe, expect, it } from "vitest";

import { sectionDoor } from "@/components/ui/section-door";
import { brandImagesAr } from "@/i18n/ar/brand-images";
import { sectionHeroAr } from "@/i18n/ar/section-hero";
import { BRAND_ASSETS, BRAND_ASSET_KEYS, badgeAsset, DECOR, fitsAsset, getBrandAsset } from "../brand-assets";
import { readImageInfo } from "../image-info";
import { hasChest, JOURNEY_PATH, partOf, PART_SIZE } from "../journey-path";

const PUBLIC = path.join(process.cwd(), "public");

describe("سجلّ صور المنصّة", () => {
  it("كلّ مفتاحٍ له ملفٌّ بمقاسه المسجَّل، واسمٌ ومكانٌ للإدارة", () => {
    expect(BRAND_ASSET_KEYS).toHaveLength(21);
    for (const key of BRAND_ASSET_KEYS) {
      const { src, width, height } = getBrandAsset(key);
      const info = readImageInfo(readFileSync(path.join(PUBLIC, src)));
      expect(info, key).toMatchObject({ width, height, ext: "webp" });
      expect(fitsAsset(key, width, height)).toBe(true);
      if (BRAND_ASSETS[key].shape === "square") expect(info!.alpha, key).toBe(true);
      const id = key.replace(".", "_");
      expect(brandImagesAr).toHaveProperty(`name_${id}`);
      expect(brandImagesAr).toHaveProperty(`place_${id}`);
    }
    for (const src of Object.values(DECOR)) expect(existsSync(path.join(PUBLIC, src)), src).toBe(true);
  });

  it("المستبدَلة تغلب الأصليّة", () => {
    const mine = { src: "https://x.test/a.webp", width: 512, height: 512 };
    expect(getBrandAsset("journey.pin", { "journey.pin": mine })).toBe(mine);
  });

  it("النسبة بسماحية 2%", () => {
    expect([fitsAsset("section.market", 1600, 900), fitsAsset("section.market", 1600, 915), fitsAsset("section.market", 1000, 1000)]).toEqual([true, true, false]);
    expect([fitsAsset("journey.map", 1080, 1920), fitsAsset("journey.map", 1920, 1080), fitsAsset("badge.khatm", 500, 509), fitsAsset("badge.khatm", 500, 520)]).toEqual([true, false, true, false]);
  });

  it("لا مسار صورةٍ من public/brand حرفيّاً خارج السجلّ", () => {
    const files = readdirSync(path.join(process.cwd(), "src"), { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !f.includes("__tests__") && !f.endsWith("brand-assets.ts"));
    expect(files.filter((f) => /["'`(]\/brand\//.test(readFileSync(path.join(process.cwd(), "src", f), "utf8")))).toEqual([]);
  });

  it("الأوسمة بأنواع شروطها القائمة، وما لا صورة له يبقى برمزه", () => {
    const none = Object.values(BadgeConditionKind).filter((k) => !badgeAsset(k)).sort();
    expect(none).toEqual(["FACES_HEARD_NO_ERROR", "FIRST_WEEK_COMPLETE", "STAGE_RECITATION_NO_ERROR", "TATHBIT_CERTIFICATE", "TRACK_OR_DEGREE_COMPLETE"]);
    expect(badgeAsset(undefined)).toBeNull();
  });
});

describe("قراءة الصورة من بايتاتها", () => {
  it("png وjpg، والملفّ المبتور أو غير الصورة ⟵ لا شيء", () => {
    expect(readImageInfo(readFileSync(path.join(PUBLIC, "icons/icon-512.png")))).toMatchObject({ type: "image/png", width: 512, height: 512, alpha: false });
    expect(readImageInfo(readFileSync(path.join(PUBLIC, "png/logo.jpeg")))).toMatchObject({ type: "image/jpeg", width: 1600, height: 1130 });
    for (const b of [Buffer.alloc(0), Buffer.from("<svg onload=alert(1)>"), readFileSync(path.join(PUBLIC, "icons/icon-512.png")).subarray(0, 14)]) expect(readImageInfo(b)).toBeNull();
  });
});

describe("باب كلّ قسم", () => {
  it("من المسار، ولا باب في الرئيسية ورحلتي وشاشات العرض", () => {
    expect(sectionDoor("/admin/circles/c1/edit")).toEqual({ asset: "section.circles", text: "circles" });
    expect(sectionDoor("/admin/display/images")?.text).toBe("mosqueScreen");
    for (const p of ["/", "/admin", "/me/journey", "/display/x", "/tv", "/admin/circlesx"]) expect(sectionDoor(p), p).toBeNull();
  });
  it("نصّ المُدَّكِر بحسب قسم القارئ، وكلّ بابٍ له نصّ", () => {
    expect(["muddakirAdmin", "muddakir", "muddakirCircle"].map((x) => sectionDoor("/admin/muddakir", x)!.text)).toEqual(["muddakir", "muddakirSupervisor", "muddakirCircle"]);
    expect(sectionDoor("/admin/circles", "muddakir")!.text).toBe("circles");
    for (const p of ["/admin/unified", "/admin/hasad", "/muddakir", "/muddakir/supervisor", "/guardian/screen", "/messages", "/admin/brand-images"]) expect(sectionHeroAr).toHaveProperty(`${sectionDoor(p)!.text}_title`);
  });
  it("لا ذكر لشاشة المسجد عند وليّ الأمر", () => expect(sectionHeroAr.family_title + sectionHeroAr.family_desc + sectionHeroAr.messages_desc).not.toContain("شاشة المسجد"));
});

describe("طريق الخريطة", () => {
  it("24 موضعاً داخل الصورة، صاعدةً من أسفلها", () => {
    expect(PART_SIZE).toBe(24);
    for (const [i, [x, y]] of JOURNEY_PATH.entries()) { expect(x).toBeGreaterThan(5); expect(x).toBeLessThan(95); if (i) expect(y).toBeLessThan(JOURNEY_PATH[i - 1]![1]); }
  });
  it("الصناديق بعد كلّ خمسٍ وعند الأخيرة، والجزء من الحاليّة", () => {
    expect(Array.from({ length: 12 }, (_, i) => i).filter((i) => hasChest(i, 12))).toEqual([4, 9, 11]);
    expect([partOf(0, 60), partOf(24, 60), partOf(-1, 60), partOf(-1, 10)]).toEqual([0, 1, 2, 0]);
  });
});
