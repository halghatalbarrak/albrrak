import { marketAr } from "@/i18n/ar/market"; // الإعلان عربيٌّ دائماً: يُنشر لأهل الحلقات
import { arNum } from "./format";
import { drawLogos, LOGO_SOURCES, logosWidth } from "./report-logos";

// إعلان الثمرة: صورةٌ 1080×1350. ألوانه من صنف ‎.ad‎ في baydar.module.css فلا يتبدّل بوضع الليل.

export const AD_W = 1080, AD_H = 1350;
export interface FruitAdData { photo: string; name: string; points: number; phrase: string }

const load = (src: string): Promise<HTMLImageElement> => new Promise((ok, no) => {
  const img = new Image();
  img.crossOrigin = "anonymous"; // وإلّا امتنع المتصفّح عن حفظ الرسم
  img.onload = () => ok(img);
  img.onerror = () => no(new Error("image"));
  // عنوانٌ يخالف المعروض في الصفحة: نسختها المحفوظة قد تكون بلا إذن القراءة.
  img.src = /^https?:/.test(src) ? `${src}${src.includes("?") ? "&" : "?"}ad=1` : src;
});

/** يحمّل خطّ النصّ. وما تعذّر منه يُرسم ببديله، ولا يمنع الإعلان. */
const fontReady = (font: string, value: string) => document.fonts.load(font, value).then(() => undefined, () => undefined);

/** يقسم النصّ أسطراً بعرضٍ أقصى. */
function wrap(c: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of text.trim().split(/\s+/)) {
    const next = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length && c.measureText(next).width <= width) lines[lines.length - 1] = next;
    else lines.push(word);
  }
  return lines;
}

/** يصغّر الخطّ حتى يدخل النصّ في عدد الأسطر، ويرسمه متوسّطاً حول ‎y‎. */
function text(c: CanvasRenderingContext2D, value: string, o: { y: number; size: number; weight: number; color: string; font: string; lines: number; width?: number }) {
  const width = o.width ?? AD_W - 160;
  let size = o.size, rows: string[] = [];
  for (; size > 24; size -= 4) {
    c.font = `${o.weight} ${size}px ${o.font}`;
    rows = wrap(c, value, width);
    if (rows.length <= o.lines && rows.every((r) => c.measureText(r).width <= width)) break;
  }
  c.fillStyle = o.color;
  rows.forEach((r, i) => c.fillText(r, AD_W / 2, o.y + (i - (rows.length - 1) / 2) * size * 1.35));
}

/** `live`: يعود false إن بدأ رسمٌ أحدث، فلا يكتب الأقدم فوقه. */
export async function drawFruitAd(canvas: HTMLCanvasElement, d: FruitAdData, live: () => boolean): Promise<void> {
  const css = getComputedStyle(canvas), v = (name: string) => css.getPropertyValue(name).trim();
  const font = css.fontFamily;
  const [photo, first, second] = await Promise.all([load(d.photo), ...LOGO_SOURCES.map(load), fontReady(`700 40px ${font}`, d.name), fontReady(`600 40px ${font}`, d.phrase)]);
  if (!live()) return;
  const c = canvas.getContext("2d")!;
  c.direction = "rtl"; c.textAlign = "center"; c.textBaseline = "middle";

  const bg = c.createLinearGradient(0, 0, 0, AD_H);
  bg.addColorStop(0, v("--ad-top")); bg.addColorStop(1, v("--ad-bottom"));
  c.fillStyle = bg; c.fillRect(0, 0, AD_W, AD_H);
  c.strokeStyle = v("--ad-gold"); c.lineWidth = 4;
  c.beginPath(); c.roundRect(28, 28, AD_W - 56, AD_H - 56, 44); c.stroke();

  const logos = [first!, second!] as const, lh = 122;
  drawLogos(c, logos, (AD_W - logosWidth(logos, lh)) / 2, 58, lh, v("--ad-card"), v("--ad-bottom"));

  // صورة الثمرة كما رُفعت: كاملةً بلا قصٍّ ولا تعديل.
  const box = { x: 90, y: 256, w: AD_W - 180, h: 590 };
  c.save();
  c.shadowColor = v("--ad-shadow"); c.shadowBlur = 40; c.shadowOffsetY = 14;
  c.fillStyle = v("--ad-card"); c.beginPath(); c.roundRect(box.x, box.y, box.w, box.h, 40); c.fill();
  c.restore();
  const pad = 26, k = Math.min((box.w - pad * 2) / photo.width, (box.h - pad * 2) / photo.height);
  c.drawImage(photo, box.x + (box.w - photo.width * k) / 2, box.y + (box.h - photo.height * k) / 2, photo.width * k, photo.height * k);

  text(c, d.name, { y: 930, size: 78, weight: 700, color: v("--ad-ink"), font, lines: 2 });

  c.font = `700 72px ${font}`;
  const points = `${arNum(d.points)} ${marketAr.storePoints}`, pw = c.measureText(points).width + 130;
  c.fillStyle = v("--ad-ink"); c.beginPath(); c.roundRect((AD_W - pw) / 2, 1018, pw, 122, 61); c.fill();
  c.fillStyle = v("--ad-gold-text"); c.fillText(points, AD_W / 2, 1082);

  text(c, d.phrase, { y: 1228, size: 44, weight: 600, color: v("--ad-soft"), font, lines: 3 });
}
