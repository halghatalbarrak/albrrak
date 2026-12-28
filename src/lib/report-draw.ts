// رسم التقرير بالتصميم المعتمد: صفحاتٌ 1080×1920، والمعروض هو المُصدَّر نفسه. ألوانه ثابتةٌ في الليل والنهار.
import type { ReportsKey } from "@/i18n/ar/reports";
import { levelNote } from "@/i18n/mastery";
import { counted } from "@/i18n/plural";
import { DECOR } from "./brand-assets";
import { hijriParts } from "./hijri-month";
import type { Locale } from "./locale";
import type { MasteryLimits } from "./points";
import type { DayReport, Marks, MonthReport, ProgramReport } from "./program-reports";
import { drawLogos, LOGO_SOURCES, logosWidth, type LogoPair } from "./report-logos";
import { fill, hijriDayMonth, hijriMonthYear, num, percent, weekday } from "./ui-format";

export const REPORT_W = 1080, REPORT_H = 1920;
const SCALE = 2, PAD = 48, INNER = 88, GAP = 23, BOTTOM = 1807, WIDTH = REPORT_W - PAD * 2;
// ألوانه متغيّرات ‎--r-*‎ في reports.module.css، تُقرأ قبل كلّ رسم.
const COLORS = [
  "page", "card", "night", "ink", "tile", "tileText", "gold", "goldText", "soft", "label", "bar", "goldA", "goldB", "track", "green", "amber", "red", "grey", "upBg", "upText", "flatBg", "flatText", "hero", "logo", "shadow", "veil1", "veil2", "veil3", "veil4", "veil5",
] as const;
let C = {} as Record<(typeof COLORS)[number], string>;
const readColors = (style: CSSStyleDeclaration) => { C = Object.fromEntries(COLORS.map((k) => [k, style.getPropertyValue(`--r-${k.replace(/[A-Z]/g, (x) => `-${x.toLowerCase()}`)}`).trim()])) as typeof C; };

type Txt = (k: ReportsKey) => string;
type Align = "start" | "center" | "end";
interface Style { size: number; weight?: number; color?: string; align?: Align; max?: number }
/** قسمٌ من الصفحة: ارتفاعه في التصميم، وأقصى ما يتمدّد إليه ليملأها. */
interface Block { h: number; max: number; draw: (y: number, h: number) => void }

const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("image")); i.src = src; });
export interface Art { photo: HTMLImageElement; divider: HTMLImageElement; logos: LogoPair }
let art: Promise<Art> | null = null;
export const loadArt = () => (art ??= Promise.all([DECOR.homeRehal, DECOR.divider, ...LOGO_SOURCES].map(load)).then(([photo, divider, a, b]): Art => ({ photo: photo!, divider: divider!, logos: [a!, b!] })).catch((e) => { art = null; throw e; }));

/** قلمٌ يعرف اتّجاه اللغة: المواضع من جهة البداية (اليمين في العربيّة)، ويجمع ما كتبه نصّاً لقارئ الشاشة. */
export class Pen {
  readonly said: string[] = [];
  constructor(readonly c: CanvasRenderingContext2D, readonly font: string, readonly rtl: boolean) {}
  /** يسار الشكل من بُعده عن جهة البداية. */
  x(start: number, w = 0) { return this.rtl ? REPORT_W - start - w : start; }
  width(value: string, size: number, weight = 400) { this.c.font = `${weight} ${size}px ${this.font}`; return this.c.measureText(value).width; }
  /** ‎at‎ من جهة البداية، و‎y‎ وسط السطر. يصغر الخطّ حتّى يدخل في ‎max‎. */
  text(value: string, at: number, y: number, { size, weight = 400, color = C.ink, align = "start", max }: Style) {
    const c = this.c;
    let px = size;
    while (max && px > 14 && this.width(value, px, weight) > max) px -= 1;
    c.font = `${weight} ${px}px ${this.font}`;
    c.direction = this.rtl ? "rtl" : "ltr"; c.textBaseline = "alphabetic"; c.fillStyle = color;
    c.textAlign = align === "center" ? "center" : (align === "start") === this.rtl ? "right" : "left";
    c.fillText(value, this.x(at), y + px * 0.34);
    this.said.push(value);
  }
  box(start: number, y: number, w: number, h: number, r: number | number[], color: string | CanvasGradient) {
    this.c.fillStyle = color; this.c.beginPath(); this.c.roundRect(this.x(start, w), y, w, h, r); this.c.fill();
  }
  card(y: number, h: number, shadow = false) {
    this.c.save();
    if (shadow) { this.c.shadowColor = C.shadow; this.c.shadowBlur = 90; this.c.shadowOffsetY = 28; }
    this.box(PAD, y, WIDTH, h, 40, C.card);
    this.c.restore();
  }
  heading(title: string, side: string | null, y: number) {
    this.text(title, INNER, y, { size: 34, weight: 700, max: side ? 520 : WIDTH - 80 });
    if (side) this.text(side, REPORT_W - INNER, y, { size: 26, weight: 500, color: C.soft, align: "end", max: 360 });
  }
  tiles(items: [string, string][], start: number, width: number, y: number, h: number) {
    const gap = 24, w = (width - gap * (items.length - 1)) / items.length;
    items.forEach(([value, label], i) => {
      const at = start + i * (w + gap);
      this.box(at, y, w, h, 32, C.tile);
      this.text(value, at + w / 2, y + h / 2 - 20, { size: 66, weight: 700, color: C.gold, align: "center", max: w - 32 });
      this.text(label, at + w / 2, y + h / 2 + 43, { size: 28, weight: 500, color: C.tileText, align: "center", max: w - 24 });
    });
  }
}

interface Ctx { limits: MasteryLimits; p: Pen; t: Txt; locale: Locale; n: (x: number) => string; art: Art }
const fixed = (x: number, k: Ctx) => k.n(x).match(/[.,]\d$/) ? k.n(x) : k.n(x) + (k.locale === "ru" ? ",0" : ".0");

/** يوزّع ما بقي من الصفحة على الأقسام القابلة للتمدّد بالتساوي. */
function flow(blocks: Block[], top: number) {
  let left = BOTTOM - top - GAP * (blocks.length - 1) - blocks.reduce((a, b) => a + b.h, 0);
  const extra = blocks.map(() => 0);
  for (let open = blocks.flatMap((b, i) => (b.max > b.h ? [i] : [])); left > 1 && open.length;) {
    const share = left / open.length;
    for (const i of open) { const add = Math.min(share, blocks[i]!.max - blocks[i]!.h - extra[i]!); extra[i]! += add; left -= add; }
    open = open.filter((i) => blocks[i]!.max - blocks[i]!.h - extra[i]! > 0.5);
  }
  let y = top;
  blocks.forEach((b, i) => { const h = b.h + extra[i]!; b.draw(y, h); y += h + GAP; });
}

/** شعار «تعلّم» ثمّ البراك من اليمين. `center`: وسط الصفحة، وإلّا في يمينها في كلّ لغة (في اليسار الفانوس). */
function logos({ p, t, art }: Ctx, y: number, h: number, center = false) {
  const w = logosWidth(art.logos, h);
  drawLogos(p.c, art.logos, center ? (REPORT_W - w) / 2 : REPORT_W - PAD - w, y, h, C.logo, C.track);
  p.said.push(t("taallum"), t("brand"));
}

function hero(k: Ctx, title: string, sub: string) {
  const { p, art: { photo } } = k, { c } = p, h = 560, ph = (photo.height / photo.width) * REPORT_W;
  c.save();
  c.beginPath(); c.rect(0, 0, REPORT_W, h); c.clip();
  c.drawImage(photo, 0, -150, REPORT_W, ph);
  const shade = c.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, C.veil1); shade.addColorStop(0.2, C.veil2); shade.addColorStop(0.55, C.veil3); shade.addColorStop(0.8, C.veil4); shade.addColorStop(1, C.veil5);
  c.fillStyle = shade; c.fillRect(0, 0, REPORT_W, h);
  c.restore();
  logos(k, 40, 116);
  p.text(title, REPORT_W / 2, 326, { size: 84, weight: 700, color: C.hero, align: "center", max: 940 });
  p.text(sub, REPORT_W / 2, 408, { size: 31, color: C.goldText, align: "center", max: 940 });
}

/** الرقم الكبير وبجانبه وصفه وفرقه عن السابق. */
function headline({ p, t, n }: Ctx, value: number, lines: [string, string], change: { value: number; text: string; since: string } | null): Block {
  return { h: 307, max: 307, draw: (y) => {
    const h = 290;
    p.card(y, h, true);
    const pill = change && (change.value ? `${fill(t(change.value > 0 ? "up" : "down"), { x: change.text })} ${change.since}` : t("same"));
    const pw = pill ? p.width(pill, 26, 700) + 46 : 0;
    const tw = Math.min(430, Math.max(...lines.map((x) => p.width(x, 42, 500)), pw));
    let size = 190;
    while (size > 60 && p.width(n(value), size, 700) > WIDTH - 80 - 48 - tw) size -= 4;
    const w = p.width(n(value), size, 700), at = (REPORT_W - w - 48 - tw) / 2, mid = y + h / 2 - (pill ? 34 : 0);
    p.text(n(value), at, y + h / 2, { size, weight: 700 });
    lines.forEach((x, i) => p.text(x, at + w + 48, mid + (i ? 34 : -34), { size: 42, weight: 500, max: tw }));
    if (pill) {
      const up = change.value > 0;
      p.box(at + w + 48, y + 189, Math.min(pw, tw), 47, 24, up ? C.upBg : C.flatBg);
      p.text(pill, at + w + 48 + Math.min(pw, tw) / 2, y + 212, { size: 26, weight: 700, color: up ? C.upText : C.flatText, align: "center", max: tw - 30 });
    }
  } };
}

function rings({ p, t, n, locale, limits }: Ctx, title: string, side: string | null, marks: Marks & { short?: number }, max = 560): Block {
  const rows = ([["excellent", marks.excellent, C.green], ["pass", marks.pass, C.amber], ["fail", marks.fail, C.red], ["short", marks.short ?? 0, C.grey]] as const).filter(([k, v]) => k !== "short" || v > 0);
  const total = rows.reduce((a, r) => a + r[1], 0);
  return { h: 424, max, draw: (y, h) => {
    p.card(y, h);
    const top = y + (h - 424) / 2, cx = p.x(238), cy = top + 246, { c } = p;
    p.heading(title, side, top + 54);
    let from = -Math.PI / 2;
    for (const [, v, color] of rows) {
      if (!v) continue;
      // في العربيّة عقارب الساعة أيضاً، كالتصميم.
      const to = from + (v / total) * Math.PI * 2, gap = v === total ? 0 : 0.012;
      c.beginPath(); c.arc(cx, cy, 120, from + gap, to - gap); c.lineWidth = 46; c.strokeStyle = color; c.stroke();
      from = to;
    }
    p.text(n(marks.excellent + marks.pass), 238, cy - 14, { size: 68, weight: 700, align: "center", max: 170 });
    p.text(t("passed"), 238, cy + 42, { size: 26, color: C.soft, align: "center", max: 170 });
    const step = rows.length > 3 ? 82 : 87;
    rows.forEach(([k, v, color], i) => {
      const ry = cy + (i - (rows.length - 1) / 2) * step;
      const note = k === "short" ? null : levelNote(k, limits, t, locale), up = note ? 17 : 0;
      p.box(442, ry - up - 12, 24, 24, 8, color);
      p.text(t(k), 483, ry - up, { size: 33, max: 380 });
      if (note) p.text(note, 483, ry + 20, { size: 25, color: C.label, max: 420 });
      p.text(n(v), REPORT_W - INNER, ry, { size: 44, weight: 700, align: "end" });
    });
  } };
}

function presence({ p, t, n, locale }: Ctx, a: NonNullable<DayReport["attendance"]>): Block {
  const kinds = [["attended", a.attended, C.ink], ["apologised", a.apologised, C.amber], ["absent", a.absent, C.red]] as const;
  const total = a.attended + a.apologised + a.absent, width = WIDTH - 86;
  // عشرةٌ في السطر، وتصغر المربّعات حين يكثر الحفّاظ حتّى تدخل كلّها.
  let cols = 10;
  while (Math.ceil(total / cols) * (width / cols) > 182) cols++;
  const step = width / cols, rows = Math.ceil(total / cols), size = step * 0.74, line = cols === 10 ? 85 : step;
  const base = 168 + rows * line;
  return { h: base, max: base + 130, draw: (y, h) => {
    p.card(y, h);
    const top = y + (h - base) / 2;
    p.heading(t("attendance"), fill(t("ofTotal"), { n: n(a.attended), of: counted(total, "ofHafiz", locale) }), top + 53);
    const all = kinds.flatMap(([, v, color]) => Array.from({ length: v }, () => color));
    all.forEach((color, i) => p.box(INNER + 3 + (i % cols) * step + (step - size) / 2 - (cols === 10 ? 12 : 0), top + 97 + Math.floor(i / cols) * line, size, size, size * 0.28, color));
    let at = INNER;
    for (const [k, v, color] of kinds) {
      const text = `${t(k)} ${n(v)}`;
      p.box(at, top + base - 60, 22, 22, 7, color);
      p.text(text, at + 32, top + base - 49, { size: locale === "ar" ? 27 : 22, color: C.label });
      at += 32 + p.width(text, locale === "ar" ? 27 : 22) + 36;
    }
  } };
}

const strip = ({ p }: Ctx, items: ([string, string] | null)[]): Block[] => {
  const shown = items.filter((x) => x !== null);
  return shown.length ? [{ h: 170, max: 170, draw: (y, h) => p.tiles(shown, PAD, WIDTH, y, h) }] : [];
};

/** الأقدم من جهة البداية والأحدث آخرها بالذهبيّ، كما في التصميم المعتمد. */
function bars({ p, t, n }: Ctx, trend: MonthReport["trend"]): Block {
  const names = t("months").split(","), most = Math.max(...trend.map((x) => x.faces), 1);
  return { h: 480, max: 720, draw: (y, h) => {
    p.card(y, h);
    p.heading(fill(t("trend"), { n: n(trend.length) }), t("inFaces"), y + 53);
    const floor = y + h - 90, tall = h - 90 - 143, gap = 21, inner = WIDTH - 80;
    const w = Math.min(200, (inner - gap * (trend.length - 1)) / trend.length), start = INNER + (inner - w * trend.length - gap * (trend.length - 1)) / 2;
    trend.forEach((x, i) => {
      const at = start + i * (w + gap), bh = Math.max(4, (x.faces / most) * tall), last = i === trend.length - 1;
      const gold = p.c.createLinearGradient(0, floor - bh, 0, floor);
      gold.addColorStop(0, C.goldA); gold.addColorStop(1, C.goldB);
      p.box(at, floor - bh, w, bh, [Math.min(18, bh), Math.min(18, bh), 6, 6], last ? gold : C.bar);
      p.text(n(x.faces), at + w / 2, floor - bh - 26, { size: 27, weight: 700, align: "center", max: w + 12 });
      p.text(names[hijriParts(x.date).month - 1]!, at + w / 2, floor + 23, { size: 22, color: C.soft, align: "center", max: w + 12 });
    });
  } };
}

/** نُشر قبل جمع البرامج: قسم مُدَّكِر منفصل، والاختبارات للأحزاب وحدها. */
const beforeMerge = (r: MonthReport) => r.muddakir !== undefined;

function goals({ p, t, n, locale }: Ctx, g: NonNullable<MonthReport["goals"]>, old: boolean): Block {
  const name = { faces: "goalFaces", exams: old ? "exams" : "goalExams", students: "goalStudents" } as const;
  const base = 110 + g.rows.length * 87;
  return { h: base, max: old ? 540 : 850, draw: (y, h) => {
    p.card(y, h);
    // ما زاد من الارتفاع يباعد بين الأهداف.
    const step = old ? 87 : Math.min(180, 87 + ((h - base) * 0.6) / g.rows.length), top = y + (h - base - (step - 87) * g.rows.length) / 2, w = WIDTH - 80;
    p.heading(fill(t("goalsOf"), { month: monthName(g.date, locale) }), g.until && fill(t("until"), { date: hijriDayMonth(g.until, locale) }), top + 53);
    g.rows.forEach((r, i) => {
      const ry = top + 128 + i * step + (step - 87) / 2, done = Math.min(1, r.done / r.target) * w;
      p.text(t(name[r.key]), INNER, ry, { size: 30, max: 560 });
      p.text(fill(t("doneOf"), { n: n(r.done), of: n(r.target) }), REPORT_W - INNER, ry, { size: 27, weight: 700, align: "end", max: 330 });
      p.box(INNER, ry + 28, w, 20, 10, C.track);
      if (done > 0) {
        const x = p.x(INNER, w), gold = p.c.createLinearGradient(p.rtl ? x + w : x, 0, p.rtl ? x : x + w, 0);
        gold.addColorStop(0, C.goldA); gold.addColorStop(1, C.goldB);
        p.box(INNER, ry + 28, Math.max(20, done), 20, 10, gold);
      }
    });
  } };
}

function muddakir(k: Ctx, m: NonNullable<MonthReport["muddakir"]>): Block {
  const { p, t, n, locale } = k;
  const items: [string, string][] = [[n(m.days), t("quranDays")], [n(m.juz), t("juzHeard")], ...(m.errorsPerJuz === null ? [] : [[fixed(m.errorsPerJuz, k), t("errorsJuz")] as [string, string]])];
  return { h: 310, max: 540, draw: (y, h) => {
    p.card(y, h);
    const top = y + (h - 310) / 2;
    p.heading(t("muddakir"), counted(m.huffaz, "hafiz", locale), top + 60);
    p.tiles(items, INNER, WIDTH - 80, top + 104, 168);
  } };
}

const monthName = (iso: string, locale: Locale) => hijriMonthYear(iso, locale).replace(/\s\d+$/, "");

function footer({ p, t, art: { divider } }: Ctx) {
  const w = 330, h = (divider.height / divider.width) * w;
  p.c.drawImage(divider, (REPORT_W - w) / 2, 1846 - h / 2, w, h);
  p.text(t("issued"), REPORT_W / 2, 1880, { size: 22, color: C.soft, align: "center" });
}

function dayPage(k: Ctx, r: DayReport) {
  const { t, n, locale } = k;
  hero(k, t("dayTitle"), fill(t(r.makeup ? "makeupSub" : "daySub"), { date: `${weekday(r.date, locale)} ${hijriDayMonth(r.date, locale)} ${hijriParts(r.date).year}` }));
  flow([
    headline(k, r.juz, [counted(r.juz, "juzHeard", locale), t("heardLine")], r.change === null ? null : { value: r.change, text: counted(Math.abs(r.change), "juz", locale), since: t("sinceDay") }),
    ...(r.attendance ? [presence(k, r.attendance)] : []),
    ...(r.mastery ? [rings(k, t("mastery"), null, r.mastery)] : []),
    ...strip(k, [r.errorsPerJuz === null ? null : [fixed(r.errorsPerJuz, k), t("errorsPerJuz")], [n(r.listeners), t("listeners")], [n(r.faces), t("faces")]]),
  ], 500);
}

const monthTitle = (r: MonthReport, k: Ctx) => `${hijriMonthYear(r.date, k.locale)}${r.until ? ` · ${fill(k.t("until"), { date: hijriDayMonth(r.until, k.locale) })}` : ""}`;

function monthPage(k: Ctx, r: MonthReport) {
  const { t, n, locale } = k;
  hero(k, t("monthTitle"), monthTitle(r, k));
  flow([
    ...(r.newFaces === null ? [] : [headline(k, r.newFaces, [counted(r.newFaces, "newFace", locale), t("memorizedLine")], r.change === null ? null : { value: r.change, text: percent(Math.abs(r.change), locale), since: t("sinceMonth") })]),
    ...strip(k, [r.beneficiaries === null ? null : [n(r.beneficiaries), t("beneficiaries")], r.reviewFaces === null ? null : [n(r.reviewFaces), t("reviewed")], r.attendance === null ? null : [percent(r.attendance, locale), t("attendancePct")]]),
    ...(r.trend.length > 1 && r.trend.some((x) => x.faces) ? [bars(k, r.trend)] : []),
    ...strip(k, [[n(r.khatm), t("khatm")], [n(r.stages), t("stages")], [n(r.gifts), t("gifts")], typeof r.juz === "number" ? [n(r.juz), t("juzTile")] : null]),
  ], r.newFaces === null ? 600 : 500);
}

const second = (r: ProgramReport): r is MonthReport => r.kind === "month" && !!(r.exams || r.muddakir || r.goals);

function monthNext(k: Ctx, r: MonthReport) {
  const { p, t, locale } = k;
  p.c.fillStyle = C.night; p.c.fillRect(0, 0, REPORT_W, 366);
  logos(k, 36, 104, true);
  p.text(t("page2"), REPORT_W / 2, 242, { size: 60, weight: 700, color: C.hero, align: "center", max: 960 });
  p.text(`${t("monthTitle")} · ${monthTitle(r, k)}`, REPORT_W / 2, 310, { size: 28, color: C.goldText, align: "center", max: 960 });
  flow([
    ...(r.exams ? [rings(k, t(beforeMerge(r) ? "exams" : "results"), counted(r.exams.excellent + r.exams.pass + r.exams.fail, "exam", locale), r.exams, beforeMerge(r) ? 560 : 640)] : []),
    ...(r.muddakir ? [muddakir(k, r.muddakir)] : []),
    ...(r.goals ? [goals(k, r.goals, beforeMerge(r))] : []),
  ], 400);
}

/** كم صفحةً لهذا التقرير. الثانية تُحذف إن لم يبقَ فيها قسم. */
export const reportPages = (r: ProgramReport): number => (second(r) ? 2 : 1);

/** يرسم صفحةً، ويعيد ما كُتب فيها نصّاً. `live`: يعود false إن بدأ رسمٌ أحدث. */
export async function drawReport(canvas: HTMLCanvasElement, r: ProgramReport, limits: MasteryLimits, page: number, t: Txt, locale: Locale, live: () => boolean): Promise<string | null> {
  const style = getComputedStyle(canvas), font = style.fontFamily, sample = `${t("brand")} 0123456789 ▲%`;
  const [pictures] = await Promise.all([loadArt(), ...[400, 500, 700].map((w) => document.fonts.load(`${w} 40px ${font}`, sample).catch(() => []))]);
  if (!live()) return null;
  readColors(style);
  canvas.width = REPORT_W * SCALE; canvas.height = REPORT_H * SCALE;
  const c = canvas.getContext("2d")!;
  c.scale(SCALE, SCALE);
  c.fillStyle = C.page; c.fillRect(0, 0, REPORT_W, REPORT_H);
  const k: Ctx = { limits, p: new Pen(c, font, locale === "ar"), t, locale, n: (x) => num(x, locale), art: pictures };
  if (r.kind === "day") dayPage(k, r);
  else if (page === 0) monthPage(k, r);
  else monthNext(k, r);
  footer(k);
  return k.p.said.join("، ");
}

/** الصفحة المرسومة صورةً بمقاس النشر 1080×1920. تُصنع فور الرسم لا عند الضغط: المتصفّح لا يفتح المشاركة إلّا في لحظة الضغط نفسها. */
export function reportPng(sheet: HTMLCanvasElement): Promise<Blob> {
  const out = document.createElement("canvas");
  out.width = REPORT_W; out.height = REPORT_H;
  const c = out.getContext("2d")!;
  c.imageSmoothingQuality = "high";
  c.drawImage(sheet, 0, 0, REPORT_W, REPORT_H);
  return new Promise((ok, no) => out.toBlob((b) => (b ? ok(b) : no(new Error("blob"))), "image/png"));
}
