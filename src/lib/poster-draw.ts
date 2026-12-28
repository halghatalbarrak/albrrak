// رسم صور النشر 1080×1920 بالتصميم المعتمد: شعار «تعلّم» ثمّ البراك أعلاها، وأرقامٌ مجموعة بلا أسماء.
import { t as text } from "@/i18n";
import type { ReportsKey } from "@/i18n/ar/reports";
import { counted } from "@/i18n/plural";
import { READINGS, type Impact } from "./donor-impact";
import { hijriParts } from "./hijri-month";
import type { Locale } from "./locale";
import { localPhone } from "./phone";
import { MIN_GROUP, roundJuz, type DayReport } from "./program-reports";
import { loadArt, Pen, REPORT_H, REPORT_W, type Art } from "./report-draw";
import { fill, hijriDayMonth, num, percent } from "./ui-format";

const SCALE = 2, PAD = 44, WIDTH = REPORT_W - PAD * 2, GAP = 20, MID = REPORT_W / 2;
/** متغيّرات ‎--p-*‎ في reports.module.css. */
const COLORS = ["paper", "page", "night", "ink", "brown", "soft", "line", "rule", "gold", "gold-a", "gold-b", "white", "veil", "clear", "green", "amber", "violet", "red", "track"] as const;
type Color = (typeof COLORS)[number];
type Txt = (k: ReportsKey) => string;
export interface Poster { p: Pen; t: Txt; locale: Locale; n: (x: number) => string; art: Art; c: Record<Color, string> }

/** يجهّز اللوحة، ويعيد ما كُتب نصّاً. `live`: يعود false إن بدأ رسمٌ أحدث. */
async function paint(canvas: HTMLCanvasElement, t: Txt, locale: Locale, live: () => boolean, draw: (k: Poster) => void): Promise<string | null> {
  const style = getComputedStyle(canvas), font = style.fontFamily, sample = `${t("brand")} 0123456789 %`;
  const [art] = await Promise.all([loadArt(), ...[400, 500, 700].map((w) => document.fonts.load(`${w} 40px ${font}`, sample).catch(() => []))]);
  if (!live()) return null;
  canvas.width = REPORT_W * SCALE; canvas.height = REPORT_H * SCALE;
  const x = canvas.getContext("2d")!;
  x.scale(SCALE, SCALE);
  const c = Object.fromEntries(COLORS.map((k) => [k, style.getPropertyValue(`--p-${k}`).trim()])) as Poster["c"];
  x.fillStyle = c.page; x.fillRect(0, 0, REPORT_W, REPORT_H);
  const k: Poster = { p: new Pen(x, font, locale === "ar"), t, locale, n: (v) => num(v, locale), art, c };
  draw(k);
  return k.p.said.join("، ");
}

/** الترويسة البيضاء: الشعاران ثمّ اسم الحلقات. وتنتهي بخطٍّ ذهبيّ عند 505. */
function letterhead({ p, t, art: { logos: [taallum, albarrak] }, c }: Poster) {
  const { c: x } = p;
  x.fillStyle = c.paper; x.fillRect(0, 0, REPORT_W, 495);
  x.fillStyle = c.rule; x.fillRect(0, 495, REPORT_W, 10);
  x.imageSmoothingQuality = "high";
  // «تعلّم» يميناً لأنّه الأساسيّ، بارتفاعين متقاربين في العين.
  const [h1, h2] = [190, 226], w1 = (taallum.width / taallum.height) * h1, w2 = (albarrak.width / albarrak.height) * h2, gap = 96;
  const left = (REPORT_W - w1 - w2 - gap) / 2;
  x.drawImage(albarrak, left, 148 - h2 / 2, w2, h2);
  x.drawImage(taallum, left + w2 + gap, 148 - h1 / 2, w1, h1);
  x.fillStyle = c.line; x.fillRect(left + w2 + gap / 2 - 1.5, 64, 3, 170);
  p.said.push(t("taallum"));
  p.text(t("brand"), MID, 340, { size: 88, weight: 700, color: c.ink, align: "center", max: 960 });
  p.text(t("posterPlace"), MID, 434, { size: 40, weight: 500, color: c.brown, align: "center", max: 960 });
}

function photo({ p, art: { photo: img }, c }: Poster, y: number, h: number, caption: string) {
  const { c: x } = p, full = (img.height / img.width) * REPORT_W;
  x.save();
  x.beginPath(); x.rect(0, y, REPORT_W, h); x.clip();
  // القصّ على المصحف، ويتّسع إلى أعلى كلّما طالت الصورة.
  x.drawImage(img, 0, y - Math.min(Math.max(0, 635 - h), full - h), REPORT_W, full);
  const veil = x.createLinearGradient(0, y + h - 190, 0, y + h);
  veil.addColorStop(0, c.clear); veil.addColorStop(1, c.veil);
  x.fillStyle = veil; x.fillRect(0, y + h - 190, REPORT_W, 190);
  x.restore();
  p.text(caption, MID, y + h - 55, { size: 42, weight: 700, color: c.white, align: "center", max: 960 });
}

type Tile = [value: string, label: string];
function tiles({ p, c }: Poster, items: Tile[], y: number, h: number) {
  const gap = 22, w = (WIDTH - gap * (items.length - 1)) / items.length;
  items.forEach(([value, label], i) => {
    const at = PAD + i * (w + gap);
    p.box(at, y, w, h, 36, c.paper);
    p.text(value, at + w / 2, y + h / 2 - 24, { size: 66, weight: 700, color: c.ink, align: "center", max: w - 32 });
    p.text(label, at + w / 2, y + h / 2 + 44, { size: 33, color: c.soft, align: "center", max: w - 24 });
  });
}

/** البطاقة الداكنة: العدد ذهبيّاً وبجانبه سطرٌ أو سطران. تعيد أوّل ما بعدها. */
function bigCard({ p, c }: Poster, y: number, h: number, value: string, lines: string[]): number {
  p.box(PAD, y, WIDTH, h, 44, c.night);
  const tw = Math.min(480, Math.max(...lines.map((x) => p.width(x, 46, 500))));
  let size = 160;
  while (size > 60 && p.width(value, size, 700) > WIDTH - 100 - tw) size -= 4;
  const w = p.width(value, size, 700), at = (REPORT_W - w - 44 - tw) / 2;
  p.text(value, at, y + h / 2, { size, weight: 700, color: c.gold });
  lines.forEach((x, i) => p.text(x, at + w + 44, y + h / 2 + (lines.length < 2 ? 0 : i ? 34 : -34), { size: 46, weight: 500, color: c.white, max: tw }));
  return y + h + GAP;
}

/** مربّع التواصل الذهبيّ. */
function callBox({ p, t, c }: Poster, phone: string, y: number, h: number) {
  const x = p.x(PAD, WIDTH), gold = p.c.createLinearGradient(x, y, x + WIDTH, y + h);
  gold.addColorStop(0, c["gold-a"]); gold.addColorStop(1, c["gold-b"]);
  p.box(PAD, y, WIDTH, h, 44, gold);
  p.text(t("posterCall"), MID, y + 84, { size: 60, weight: 700, color: c.ink, align: "center", max: WIDTH - 80 });
  p.box(PAD + 40, y + 144, WIDTH - 80, 160, 80, c.night);
  // الرقم من اليسار في كلّ لغة.
  p.text(`\u2066${localPhone(phone)}\u2069`, MID, y + 226, { size: 88, weight: 700, color: c.white, align: "center", max: WIDTH - 200 });
  p.text(t("posterVia"), MID, y + 354, { size: 38, weight: 500, color: c.ink, align: "center", max: WIDTH - 80 });
}

/** ما تحتاجه الصورة من تقرير اليوم. */
type PosterDay = Pick<DayReport, "date" | "makeup" | "juz" | "faces"> & { listeners: number | null; attended: number; excellent: number | null; pass: number | null };
export const posterDay = (r: DayReport): PosterDay => ({ ...r, attended: r.attendance?.attended ?? 0, excellent: r.mastery?.excellent ?? null, pass: r.mastery?.pass ?? null });

/** صورة برنامج الحصاد للنشر. بلا رقم تواصلٍ يختفي مربّعه وتتّسع الصورة مكانه. */
export function drawHarvestPoster(canvas: HTMLCanvasElement, r: PosterDay, phone: string | null, t: Txt, locale: Locale, live: () => boolean): Promise<string | null> {
  return paint(canvas, t, locale, live, (k) => {
    const { p, n, c } = k, came = r.attended;
    const rows = [
      [...(came ? [[n(came), counted(came, "hafizLabel", locale)] as Tile] : []), ...(r.listeners === null ? [] : [[n(r.listeners), counted(r.listeners, "listenerLabel", locale)] as Tile]), [n(r.faces), counted(r.faces, "faceLabel", locale)] as Tile],
      r.excellent !== null && r.pass !== null ? [
        [n(r.excellent), t("excellent")] as Tile, [n(r.pass), t("pass")] as Tile,
        ...(came >= MIN_GROUP ? [[n(roundJuz(r.juz / came)), counted(roundJuz(r.juz / came), "juzEach", locale)] as Tile] : []),
      ] : [],
    ].filter((x) => x.length);
    const free = (phone ? 0 : 414) + (2 - rows.length) * 189, grow = Math.min(free, 330), rest = (free - grow) / (rows.length + 1);
    letterhead(k);
    photo(k, 505, 272 + grow, fill(t("posterDay"), { date: `${hijriDayMonth(r.date, locale)}${locale === "en" ? "," : ""} ${hijriParts(r.date).year}` }));
    let y = 807 + grow;
    y = bigCard(k, y, 220 + rest, n(r.juz), [counted(r.juz, "juzHeard", locale), t("heardLine")]);
    for (const row of rows) { tiles(k, row, y, 169 + rest); y += 169 + rest + GAP; }
    p.text(t(r.makeup ? "posterProgram" : "posterTime"), MID, y + 24, { size: 35, weight: 500, color: c.brown, align: "center", max: WIDTH });
    if (phone) callBox(k, phone, 1474, 418);
  });
}

/** صورة «أثر عطائك» لمدّة: الصفحات والآيات والحروف، وأنواعها، ومن استفاد. */
export function drawImpactPoster(canvas: HTMLCanvasElement, r: Impact, title: string, sub: string, locale: Locale, live: () => boolean): Promise<string | null> {
  const say = (key: string) => text(locale, "impact", key);
  return paint(canvas, (key) => text(locale, "reports", key), locale, live, (k) => {
    const { p, n, c } = k, parts = READINGS.filter((x) => r.parts[x] !== null), most = Math.max(1, ...parts.map((x) => r.parts[x]!));
    const tail = [
      r.people === null ? null : [n(r.people), counted(r.people, "personLabel", locale)], r.attendance === null ? null : [percent(r.attendance, locale), say("attendance")], r.khatm === null ? null : [n(r.khatm), counted(r.khatm, "khatmLabel", locale)],
    ].filter((x): x is Tile => x !== null);
    const free = (4 - parts.length) * 70 + (tail.length ? 0 : 189);
    letterhead(k);
    photo(k, 505, 240 + free, `${title} · ${sub}`);
    let y = 765 + free;
    y = bigCard(k, y, 220, n(r.pages!), [counted(r.pages!, "pageRead", locale)]);
    tiles(k, [[n(r.ayahs!), counted(r.ayahs!, "ayahLabel", locale)], [n(r.letters!), counted(r.letters!, "letterLabel", locale)]], y, 169);
    y += 169 + GAP;
    const h = 84 + parts.length * 70, colors = { hifz: c.green, tarseekh: c.amber, review: c.violet, sard: c.red };
    p.box(PAD, y, WIDTH, h, 36, c.paper);
    p.text(say("where"), PAD + 36, y + 46, { size: 36, weight: 700, color: c.ink, max: WIDTH - 72 });
    parts.forEach((x, i) => {
      const at = y + 112 + i * 70, from = PAD + 330, w = WIDTH - 330 - 210;
      p.text(say(x), PAD + 36, at, { size: 34, color: c.ink, max: 280 });
      p.box(from, at - 13, w, 26, 13, c.track);
      if (r.parts[x]) p.box(from, at - 13, Math.max(26, (r.parts[x]! / most) * w), 26, 13, colors[x]);
      p.text(n(r.parts[x]!), REPORT_W - PAD - 36, at, { size: 38, weight: 700, color: c.ink, align: "end", max: 160 });
    });
    y += h + GAP;
    if (tail.length) { tiles(k, tail, y, 169); y += 169 + GAP; }
    p.box(PAD, y, WIDTH, REPORT_H - 28 - y, 36, c.night);
    p.text(say("hadithLetter"), MID, y + 48, { size: 34, weight: 500, color: c.white, align: "center", max: WIDTH - 60 });
    p.text(say("hadithLetterBy"), MID, y + 96, { size: 26, color: c.gold, align: "center", max: WIDTH - 60 });
  });
}
