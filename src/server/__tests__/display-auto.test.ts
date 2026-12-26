import { describe, expect, it } from "vitest";

import { barAd, nextPrayer, withBoard } from "@/lib/display-board";
import { spanAr } from "@/i18n/ar/display-board";
import { segments, showWindows } from "@/lib/display-auto";
import { activeSeasons, buildFrames, hijriOf, pickImages, type FrameImage, type LibraryImage } from "@/lib/display-seasons";
import { addDays } from "@/lib/hijri-month";
import { makkahDayBounds } from "@/lib/makkah-day";
import { madinahPrayerMs, prayerDays } from "../display/prayer-times";

// الجدول التلقائيّ وأولويّة الصور عند حدود الأوقات (بند ١٠) — دوالّ نقيّة بتواريخ ثابتة.

const midnight = (d: string) => makkahDayBounds(d).start.getTime();
const prayers = (d: string) => madinahPrayerMs(d);
const at = (list: ReturnType<typeof segments>, ms: number) => list.find((s) => s.startMs <= ms && ms < s.endMs)!;
const WED = "2026-12-30", THU = "2026-12-31", FRI = "2027-01-01", SAT = "2027-01-02", SUN = "2027-01-03";

describe("الجدول عند حدود الأوقات", () => {
  const list = segments(WED, 5, midnight, prayers);
  const p = prayers(WED), HOUR = 3_600_000;
  it("الأربعاء: العصر ثمّ المغرب ثمّ مُدَّكِر ثلاث ساعات، والحدّ للعرض التالي", () => {
    expect([p.ASR - 1, p.ASR, p.MAGHRIB - 1, p.MAGHRIB, p.ISHA - 1, p.ISHA, p.ISHA + 3 * HOUR - 1, p.ISHA + 3 * HOUR].map((ms) => at(list, ms).show))
      .toEqual([null, "ASR", "ASR", "MAGHRIB", "MAGHRIB", "MUDDAKIR", "MUDDAKIR", null]);
  });
  it("الخميس بعد العشاء صورٌ لا مُدَّكِر، والجمعة والسبت صورٌ كلّها، والأحد تعود الحلقات", () => {
    expect(at(list, prayers(THU).ISHA).show).toBeNull();
    for (const d of [FRI, SAT]) expect(list.filter((s) => s.day === d).every((s) => s.show === null)).toBe(true);
    expect(at(list, prayers(SUN).ASR).show).toBe("ASR");
  });
  it("متّصلٌ بلا فراغٍ من منتصف الليل إلى آخره", () => {
    expect(list[0]!.startMs).toBe(midnight(WED));
    expect(list.at(-1)!.endMs).toBe(midnight(addDays(WED, 5)));
    for (let i = 1; i < list.length; i++) expect(list[i]!.startMs).toBe(list[i - 1]!.endMs);
  });
  it("قبل الفجر: صلاته عشاءُ الأمس، واليوم يومه", () => {
    expect(at(list, midnight(THU))).toMatchObject({ day: THU, prayer: "ISHA" });
    expect(at(list, prayers(THU).FAJR - 1).prayer).toBe("ISHA");
    expect(at(list, prayers(THU).FAJR).prayer).toBe("FAJR");
  });
  it("المواعيد ثابتة: الأحد–الخميس كلّ أسبوع", () => {
    expect(showWindows(WED, p).map((w) => w.show)).toEqual(["ASR", "MAGHRIB", "MUDDAKIR"]);
    expect(showWindows(SUN, prayers(SUN)).map((w) => w.show)).toEqual(["ASR", "MAGHRIB"]);
  });
  it("مُدَّكِر إن جاوز منتصف الليل أكمل في اليوم التالي", () => {
    const late = (d: string) => { const t = prayers(d); return { ...t, ISHA: t.ISHA + 120 * 60_000 }; };
    const today = segments(THU, 1, midnight, late);
    expect(today[0]).toMatchObject({ show: "MUDDAKIR", startMs: midnight(THU), endMs: late(WED).ISHA + 3 * HOUR });
    expect(today[1]!.show).toBeNull();
  });
});

const names = (d: string, adjust = 0) => activeSeasons(d, adjust).map((s) => s.slot);

describe("المواسم وحدودها (1448)", () => {
  it("دخول رمضان: آخر 7 أيّام من شعبان", () => {
    expect(names("2027-01-31")).not.toContain("SHABAN_LAST");
    expect(names("2027-02-01")).toContain("SHABAN_LAST");
    expect(names("2027-02-07")).toContain("SHABAN_LAST");
    expect(names("2027-02-08")).toEqual(["RAMADAN"]);
  });
  it("العشر الأواخر من 21، والعيد 1–3 شوّال، ثمّ الستّ", () => {
    expect(names("2027-02-27")).toEqual(["RAMADAN"]);
    expect(names("2027-02-28")).toEqual(["RAMADAN_LAST"]);
    expect(names("2027-03-09")).toEqual(["EID_FITR"]);
    expect(names("2027-03-11")).toEqual(["EID_FITR"]);
    expect(names("2027-03-13")).toEqual(["SHAWWAL_SIX"]);
  });
  it("ذو الحجّة: الأقصر أوّلاً، ويوم عرفة يغلب", () => {
    expect(names("2027-05-13")).toEqual(["HIJJAH_TEN"]);
    expect(names("2027-05-15")).toEqual(["ARAFAH", "HAJJ"]);
    expect(names("2027-05-16")).toEqual(["EID_ADHA", "HAJJ"]);
    expect(names("2027-05-19")).toEqual(["EID_ADHA", "HAJJ"]); // 13: تشريقٌ لا أيّام بيض
    expect(names("2027-05-20")).toEqual(["WHITE_DAYS"]);
  });
  it("الجمعة آخر مواسم اليوم الواحد، والوطنيّة من تاريخها الميلاديّ", () => {
    expect(names("2027-05-14")).toEqual(["FRIDAY", "HAJJ", "HIJJAH_TEN"]);
    expect(names("2027-02-22")[0]).toBe("FOUNDING_DAY");
    expect(names("2028-09-23")[0]).toBe("NATIONAL_DAY");
    expect(names("2027-06-14")).toContain("ASHURA");
  });
  it("تعديل الرؤية يقدّم التاريخ أو يؤخّره يوماً", () => {
    expect(hijriOf("2027-02-08", -1)).toMatchObject({ month: 8, day: 30 });
    expect(names("2027-02-08", -1)).toEqual(["SHABAN_LAST"]);
    expect(names("2027-02-07", 1)).toEqual(["RAMADAN"]);
  });
  it("موسمٌ يحدّده المدير: شاملٌ لطرفيه، ومن يومٍ واحدٍ يغلب الفترة", () => {
    const dates = [{ year: 1448, season: "EXAMS", startsOn: "2027-01-03", endsOn: "2027-01-14" }, { year: 1448, season: "SPECIAL_1", startsOn: "2027-01-05", endsOn: "2027-01-05" }];
    const on = (d: string) => activeSeasons(d, 0, dates).map((s) => s.slot);
    expect(on("2027-01-02")).not.toContain("EXAMS");
    expect(on("2027-01-03")).toEqual(["EXAMS"]);
    expect(on("2027-01-05")).toEqual(["SPECIAL_1", "EXAMS"]);
    expect(on("2027-01-15")).not.toContain("EXAMS");
  });
});

describe("أيّ الصور تظهر؟", () => {
  const img = (id: string, slot: string, year: number | null, more: Partial<LibraryImage> = {}) => ({ id, slot, year, hidden: false, prayers: [] as string[], ...more });
  const pick = (d: string, images: ReturnType<typeof img>[], prayer: "FAJR" | "ISHA" = "FAJR") => { const r = pickImages(d, prayer, images); return [r.slot, r.year, r.images.map((i) => i.id).join()]; };
  const D = "2027-05-15"; // يوم عرفة 1448
  const all = [img("day", "ARAFAH", 1448), img("span", "HAJJ", 1448), img("month", "M12", 1448), img("base", "DEFAULT", null)];
  it("اليوم ثمّ الفترة ثمّ الشهر ثمّ الافتراضيّة", () => {
    expect([0, 1, 2, 3, 4].map((n) => pick(D, all.slice(n))[2])).toEqual(["day", "span", "month", "base", ""]);
  });
  it("ما لا يناسب الصلاة يُنتقل عنه، وما بلا صلاةٍ يظهر معها", () => {
    const images = [img("isha", "ARAFAH", 1448, { prayers: ["ISHA"] }), img("base", "DEFAULT", null)];
    expect(pick(D, images, "FAJR")[2]).toBe("base");
    expect(pick(D, images, "ISHA")[2]).toBe("isha");
    expect(pick(D, [...images, img("any", "ARAFAH", 1448)], "ISHA")[2]).toBe("isha,any");
  });
  it("بلا صورٍ لهذا العام ⟵ أقرب عامٍ سابق، لا عامٌ قادم", () => {
    const images = [img("y48", "RAMADAN", 1448), img("y50", "RAMADAN", 1450), img("y53", "RAMADAN", 1453)];
    const ramadan1451 = Array.from({ length: 40 }, (_, i) => addDays("2030-01-01", i)).find((d) => hijriOf(d).month === 9)!;
    expect(hijriOf(ramadan1451).year).toBe(1451);
    expect(pick(ramadan1451, images)).toEqual(["RAMADAN", 1450, "y50"]);
  });
  it("ما أخفاه المدير هذا العام لا يعود من عامٍ سابق", () => {
    const next = Array.from({ length: 400 }, (_, i) => addDays("2028-01-01", i)).find((d) => hijriOf(d).month === 12 && hijriOf(d).day === 9)!;
    expect(pick(next, [img("old", "ARAFAH", 1448), img("off", "ARAFAH", hijriOf(next).year, { hidden: true }), img("base", "DEFAULT", null)])[2]).toBe("base");
  });
});

describe("دورة الصور والإعلانات", () => {
  const im = (n: number): FrameImage[] => Array.from({ length: n }, (_, i) => ({ url: String(i + 1), durationSec: null }));
  const text = (frames: ReturnType<typeof buildFrames>) => frames.map((f) => (f.type === "ad" ? `(${f.text})` : f.urls.join("+"))).join(" ");
  const ad = (t: string, everyN: number) => ({ url: null, text: t, durationSec: null, everyN });
  it("صورةٌ أو صورتان أو ثلاثٌ معاً، بلا خانةٍ فارغة", () => {
    expect(text(buildFrames(im(3), [], 1, 20))).toBe("1 2 3");
    expect(text(buildFrames(im(3), [], 2, 20))).toBe("1+2 3+1 2+3");
    expect(text(buildFrames(im(2), [], 3, 20))).toBe("1+2");
  });
  it("الإعلان بعد عدد الصور المحدّد ولو زاد على عددها", () => {
    expect(text(buildFrames(im(4), [ad("أ", 2)], 1, 20))).toBe("1 2 (أ) 3 4 (أ)");
    expect(text(buildFrames(im(2), [ad("أ", 3)], 1, 20))).toBe("1 2 1 (أ) 2 1 2 (أ)");
    expect(text(buildFrames([], [ad("أ", 3)], 1, 20))).toBe("(أ)");
    expect(buildFrames(im(50), [ad("أ", 49), ad("ب", 47)], 3, 20).length).toBeLessThan(1000);
  });
  it("مدّة الصورة بعينها تغلب مدّة العام", () => {
    expect(buildFrames([{ url: "a", durationSec: 60 }, { url: "b", durationSec: null }], [], 1, 20).map((f) => f.durationSec)).toEqual([60, 20]);
  });
});

describe("الشاشة الافتراضيّة", () => {
  const days = prayerDays(WED, 3), p = prayers(WED);
  it("الشروق بين الفجر والظهر، ومواقيتها مواقيت الجدول نفسها", () => {
    expect(days.map((d) => d.day)).toEqual([WED, THU, FRI]);
    expect(days[0]!.at).toMatchObject(p);
    for (const d of days) { expect(d.at.SUNRISE).toBeGreaterThan(d.at.FAJR); expect(d.at.SUNRISE).toBeLessThan(d.at.DHUHR); }
  });
  it("الصلاة القادمة عند الحدود: الشروق ليس صلاة، وبعد العشاء فجر الغد", () => {
    expect(nextPrayer(days, p.ASR - 23 * 60_000)).toEqual({ prayer: "ASR", minutes: 23 });
    expect(nextPrayer(days, p.ASR - 1)).toEqual({ prayer: "ASR", minutes: 1 });
    expect(nextPrayer(days, p.ASR)!.prayer).toBe("MAGHRIB");
    expect(nextPrayer(days, p.FAJR)!.prayer).toBe("DHUHR");
    expect(nextPrayer(days, p.ISHA)).toEqual({ prayer: "FAJR", minutes: Math.ceil((prayers(THU).FAJR - p.ISHA) / 60_000) });
    expect(nextPrayer([], p.ISHA)).toBeNull();
  });
  it("ما بقي بالعربيّة", () => {
    expect([1, 2, 5, 23, 60, 62, 125, 185, 660].map(spanAr)).toEqual(["دقيقة", "دقيقتين", "5 دقائق", "23 دقيقة", "ساعة", "ساعة ودقيقتين", "ساعتين و5 دقائق", "3 ساعات و5 دقائق", "11 ساعة"]);
  });
  it("الإعلان القصير في الشريط، والطويل وما فيه صورةٌ شاشةٌ وحده، واللوحة تعود بعد كلّ صورة", () => {
    const ad = (text: string | null, url: string | null = null) => ({ url, text, durationSec: null, everyN: 1 });
    const ads = [ad("أ"), ad("ب"), ad("ط".repeat(111)), ad(null, "/x.webp")];
    expect([0, 9_999, 10_000, 20_000].map((ms) => barAd(ads, ms))).toEqual(["أ", "أ", "ب", "أ"]);
    expect(barAd(ads.slice(2), 0)).toBeNull();
    const one = buildFrames([{ url: "/a.webp", durationSec: 10 }, { url: "/b.webp", durationSec: 10 }], [], 1, 10);
    expect(withBoard(one).map((f) => f.type)).toEqual(["board", "images", "board", "images"]);
    expect(withBoard([]).map((f) => f.type)).toEqual(["board"]);
  });
});
