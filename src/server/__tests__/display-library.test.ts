import { DisplayScreenKind, Gender, PointGrantSource, ProgramKey, Role, TimeSlot } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { NO_ADJUST } from "@/lib/display-schedule";
import { buildTimeline, previewTimeline, screenToday, type TvSegment } from "../display/auto";
import { addImage, copyYear, deleteImage, getLibrary, reorderImages, setHijriAdjust, setImage, setSeasonDate, setYearView } from "../display/library";
import { getPreview, getPublicScreen } from "../display/public";
import { createScreen, issueToken } from "../display/screens";
import { prisma, resetDb } from "../testing/helpers";
import { createProgram, createStudent, createUser } from "../testing/factories";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

// مكتبة صور المسجد والجدول التلقائيّ على قاعدةٍ حقيقيّة (بند ١٠).

const admin = async () => (await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] })).id;
const mosque = async () => ({ id: (await createScreen({ kind: DisplayScreenKind.MOSQUE, nameAr: "مسجد" }, prisma)).id, adjust: NO_ADJUST });
const NOON = new Date("2026-12-30T10:00:00Z"); // الأربعاء 13:00 بمكّة، رجب 1448
const ASR = new Date("2026-12-30T13:00:00Z"); // 16:00
const urls = (s: TvSegment) => s.plan?.images.map((i) => i.url);

async function circle(nameAr: string, timeSlot: TimeSlot, programId: string, points: number[], gender: Gender = Gender.MALE) {
  const c = await prisma.circle.create({ data: { nameAr, timeSlot, gender } });
  const item = await prisma.pointItem.create({ data: { nameAr: `بند ${nameAr}`, value: 1, grantSource: PointGrantSource.ADMIN } });
  for (const amount of points) {
    const { student } = await createStudent(prisma);
    await prisma.enrollment.create({ data: { studentId: student.id, circleId: c.id, programId } });
    await prisma.pointTransaction.create({ data: { studentId: student.id, pointItemId: item.id, amount, grantSource: PointGrantSource.ADMIN } });
  }
  return c.id;
}

describe("الصلاحيّة والتحقّق", () => {
  it("غير مدير المنصّة يُرفض من كلّ إجراء", async () => {
    const teacher = (await createUser(prisma, { roles: [Role.TEACHER] })).id;
    const { id } = await addImage(await admin(), { slot: "DEFAULT", year: null, imageUrl: "https://x/a.jpg" }, prisma);
    for (const run of [
      () => addImage(teacher, { slot: "DEFAULT", year: null, imageUrl: "https://x/b.jpg" }, prisma), () => setImage(teacher, id, { hidden: true }, prisma),
      () => deleteImage(teacher, id, prisma), () => reorderImages(teacher, "DEFAULT", null, [id], prisma), () => setYearView(teacher, 1448, 1, 20, prisma),
      () => setSeasonDate(teacher, { year: 1448, season: "EXAMS", startsOn: "2027-01-01", endsOn: "2027-01-02" }, prisma),
      () => setHijriAdjust(teacher, 1, prisma), () => copyYear(teacher, 1448, 1449, prisma),
    ]) await expect(run()).rejects.toThrow();
    expect(await prisma.displayImage.count({ where: { deletedAt: null, hidden: false } })).toBe(1);
  });
  it("عامٌ خارج المدى، وخانةٌ مجهولة، ومدّةٌ غير معروضة، وتاريخٌ مقلوب", async () => {
    const a = await admin();
    const { id } = await addImage(a, { slot: "RAMADAN", year: 1448, imageUrl: "u" }, prisma);
    await expect(addImage(a, { slot: "RAMADAN", year: 1458, imageUrl: "u" }, prisma)).rejects.toThrow();
    await expect(addImage(a, { slot: "XX", year: 1448, imageUrl: "u" }, prisma)).rejects.toThrow();
    await expect(setImage(a, id, { durationSec: 7 }, prisma)).rejects.toThrow();
    await expect(setImage(a, id, { prayers: ["X"] }, prisma)).rejects.toThrow();
    await expect(setSeasonDate(a, { year: 1448, season: "EXAMS", startsOn: "2027-01-02", endsOn: "2027-01-01" }, prisma)).rejects.toThrow();
    await expect(setSeasonDate(a, { year: 1448, season: "RAMADAN", startsOn: "2027-01-01", endsOn: "2027-01-02" }, prisma)).rejects.toThrow();
    await expect(setHijriAdjust(a, 2, prisma)).rejects.toThrow();
    await expect(copyYear(a, 1449, 1448, prisma)).rejects.toThrow();
  });
});

describe("المكتبة", () => {
  it("ترتيبٌ وإخفاءٌ وحذفٌ ناعم، والعام الحاليّ تلقائيّ", async () => {
    const a = await admin();
    const ids: string[] = [];
    for (const u of ["a", "b", "c"]) ids.push((await addImage(a, { slot: "M7", year: 1448, imageUrl: u }, prisma)).id);
    await reorderImages(a, "M7", 1448, [ids[2]!, ids[0]!, ids[1]!], prisma);
    await deleteImage(a, ids[0]!, prisma);
    await setImage(a, ids[1]!, { hidden: true, prayers: ["ISHA", "FAJR"], durationSec: 60 }, prisma);
    const lib = await getLibrary(null, prisma, NOON);
    expect([lib.year, lib.currentYear, lib.shownSlot]).toEqual([1448, 1448, "M7"]);
    expect(lib.images.map((i) => [i.imageUrl, i.hidden, i.prayers, i.durationSec])).toEqual([["c", false, [], null], ["b", true, ["FAJR", "ISHA"], 60]]);
    expect(await prisma.displayImage.count()).toBe(3); // الحذف ناعم
    expect((await getLibrary(1450, prisma, NOON)).images).toEqual([]);
  });
  it("النسخ من عامٍ سابق: كلّ شيءٍ ما عدا الخانة المشغولة، ولا يتكرّر، والإعلان في موعده الهجريّ", async () => {
    const a = await admin();
    await addImage(a, { slot: "RAMADAN", year: 1448, imageUrl: "r48" }, prisma);
    await addImage(a, { slot: "M7", year: 1448, imageUrl: "m48" }, prisma);
    await addImage(a, { slot: "M7", year: 1449, imageUrl: "m49" }, prisma);
    await addImage(a, { slot: "DEFAULT", year: null, imageUrl: "base" }, prisma);
    const ad = await addImage(a, { slot: "AD", year: 1448, textAr: "درسٌ بعد العشاء" }, prisma, NOON);
    await setImage(a, ad.id, { startsOn: "2027-02-08", endsOn: "2027-02-10" }, prisma); // 1–3 رمضان 1448
    await setYearView(a, 1448, 3, 30, prisma);
    expect(await copyYear(a, 1448, 1449, prisma)).toEqual({ copied: 2 });
    expect(await copyYear(a, 1448, 1449, prisma)).toEqual({ copied: 0 });
    const lib = await getLibrary(1449, prisma, NOON);
    expect(lib.images.filter((i) => i.slot !== "AD").map((i) => i.imageUrl).sort()).toEqual(["base", "m49", "r48"]);
    expect(lib.view).toEqual({ perView: 3, durationSec: 30 });
    const moved = lib.images.find((i) => i.slot === "AD")!;
    expect(Math.abs((Date.parse(moved.startsOn!) - Date.parse("2028-01-28")) / 86_400_000)).toBeLessThanOrEqual(1); // 1 رمضان 1449
    expect((await getLibrary(1448, prisma, NOON)).images).toHaveLength(4); // الأصل كما هو
  });
});

describe("الشاشة", () => {
  it("بلا صورٍ ولا طلابٍ: مقاطع متّصلة، والخلفيّة مكان الفراغ", async () => {
    const t = await buildTimeline(await mosque(), prisma, NOON);
    expect(t.segments.length).toBeGreaterThan(0);
    expect(t.segments.every((s) => s.show === null && s.plan !== null)).toBe(true);
    expect(t.segments[0]!.endMs).toBeGreaterThan(NOON.getTime());
  });
  it("الصور تتبدّل عند الصلاة، والإعلان في مدّته وحدها، وطريقة العرض من العام", async () => {
    const a = await admin();
    await addImage(a, { slot: "DEFAULT", year: null, imageUrl: "any" }, prisma);
    const fajr = await addImage(a, { slot: "DEFAULT", year: null, imageUrl: "asr" }, prisma);
    await setImage(a, fajr.id, { prayers: ["ASR"] }, prisma);
    const ad = await addImage(a, { slot: "AD", year: 1448, textAr: "إعلان" }, prisma, NOON);
    await setImage(a, ad.id, { startsOn: "2026-12-31", endsOn: "2026-12-31", everyN: 1 }, prisma);
    await setYearView(a, 1448, 2, 10, prisma);
    const t = await buildTimeline(await mosque(), prisma, NOON);
    expect(t.segments.slice(0, 2).map(urls)).toEqual([["any"], ["any", "asr"]]);
    expect(t.segments[0]!.plan).toMatchObject({ perView: 2, durationSec: 10, ads: [], slot: "DEFAULT" });
    expect(t.segments.filter((s) => s.startMs >= Date.parse("2026-12-30T21:00:00Z")).every((s) => s.plan!.ads[0]?.text === "إعلان")).toBe(true);
  });
  it("وقت العصر: ترتيب حلقات العصر للبنين ومنافستها، بلا حلقات المغرب ولا البنات، وبلا معرّفات", async () => {
    const p = await createProgram(prisma, ProgramKey.MARAQI);
    const ids = [await circle("الصفا", TimeSlot.ASR, p.id, [10, 30]), await circle("المروة", TimeSlot.ASR, p.id, [50]),
      await circle("قباء", TimeSlot.MAGHRIB, p.id, [900]), await circle("بنات", TimeSlot.ASR, p.id, [800], Gender.FEMALE)];
    const s = await mosque();
    const { token } = await issueToken(s.id, prisma);
    const r = await getPublicScreen(token, "1.1.1.1", prisma, ASR);
    const data = (r as { data: { segments: TvSegment[]; shows: Record<string, { type: string; ranking?: { points: number }[]; circles?: { name: string; average: number }[] }[]>; slides: unknown[] } }).data;
    expect(data.segments[0]!.show).toBe("ASR");
    expect(data.shows.ASR!.map((x) => x.type)).toEqual(["program", "circles"]);
    expect(data.shows.ASR![0]!.ranking!.map((x) => x.points)).toEqual([50, 30, 10]);
    expect(data.shows.ASR![1]!.circles!.map((c) => [c.name, c.average])).toEqual([["المروة", 50], ["الصفا", 20]]);
    expect(data.slides).toHaveLength(2);
    for (const id of [...ids, s.id, p.id]) expect(JSON.stringify(data)).not.toContain(id);
    // وصفحة الإدارة تقول الشيء نفسه.
    expect((await screenToday(s, prisma, ASR)).now.show).toBe("ASR");
  });
  it("المجموعة المحفوظة لحلقات العصر تحلّ محلّ الترتيب التلقائيّ في وقتها", async () => {
    const p = await createProgram(prisma, ProgramKey.MARAQI);
    const c = await circle("الصفا", TimeSlot.ASR, p.id, [1, 2, 3]);
    const s = await mosque();
    const g = await prisma.displayGroup.create({ data: { screenId: s.id, nameAr: "نجوم العصر", circleIds: [c] } });
    await prisma.displaySlide.create({ data: { screenId: s.id, ordinal: 0, kind: "GROUP", groupId: g.id } });
    const t = await previewTimeline(s, { show: "ASR" }, prisma, NOON);
    expect(t.shows.ASR).toMatchObject([{ programNameAr: "نجوم العصر" }]);
  });
  it("الصور المحفوظة في الشرائح تبقى حتى تُرفع صورٌ افتراضيّة", async () => {
    const s = await mosque();
    await prisma.displaySlide.create({ data: { screenId: s.id, ordinal: 0, kind: "IMAGE", imageUrl: "saved", durationSec: 15 } });
    expect(urls((await buildTimeline(s, prisma, NOON)).segments[0]!)).toEqual(["saved"]);
    await addImage(await admin(), { slot: "DEFAULT", year: null, imageUrl: "new" }, prisma);
    expect(urls((await buildTimeline(s, prisma, NOON)).segments[0]!)).toEqual(["new"]);
  });
  it("الاستعراض لا يغيّر المعروض", async () => {
    const s = await mosque();
    await addImage(await admin(), { slot: "RAMADAN", year: 1450, imageUrl: "r50" }, prisma);
    const before = JSON.stringify(await buildTimeline(s, prisma, NOON));
    const p = (await getPreview(s.id, { slot: "RAMADAN", year: 1450 }, prisma, NOON))!;
    expect(urls(p.segments[0]!)).toEqual(["r50"]);
    expect(JSON.stringify(await buildTimeline(s, prisma, NOON))).toBe(before);
  });
  it("تعديل الرؤية يبدّل صور الموسم فوراً", async () => {
    const a = await admin(), s = await mosque();
    await addImage(a, { slot: "RAMADAN", year: 1448, imageUrl: "ramadan" }, prisma);
    await addImage(a, { slot: "DEFAULT", year: null, imageUrl: "base" }, prisma);
    const first = new Date("2027-02-08T09:00:00Z"); // 1 رمضان بأمّ القرى
    expect(urls((await buildTimeline(s, prisma, first)).segments[0]!)).toEqual(["ramadan"]);
    await setHijriAdjust(a, -1, prisma);
    expect(urls((await buildTimeline(s, prisma, first)).segments[0]!)).toEqual(["base"]);
  });
});
