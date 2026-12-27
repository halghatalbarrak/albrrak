// شعارا التقارير كما وردا، بلا إعادة رسمٍ ولا تغيير لون: «تعلّم» يميناً لأنّه الأساسيّ، ثمّ البراك، على لوحٍ أبيض بارتفاعٍ واحد.
// للصفحات: src/components/ReportLogos.tsx. وهذا للصور المرسومة.
import { DECOR } from "./brand-assets";

export const LOGO_SOURCES = [DECOR.taallum, "/png/logo.png"] as const;
export type LogoPair = readonly [taallum: HTMLImageElement, albarrak: HTMLImageElement];

/** عرض اللوح لارتفاع شعارٍ معيّن. */
export const logosWidth = ([a, b]: LogoPair, h: number): number => (a.width / a.height + b.width / b.height) * h + h * 0.9;

/** يرسم اللوح من يساره ‎x‎ وأعلاه ‎y‎، وارتفاع كلّ شعارٍ فيه ‎h‎. ويعيد ارتفاع اللوح. */
export function drawLogos(c: CanvasRenderingContext2D, logos: LogoPair, x: number, y: number, h: number, plate: string, line: string): number {
  const pad = h * 0.2, edge = h * 0.25, gap = h * 0.4, width = logosWidth(logos, h), [first, second] = logos;
  c.save();
  c.imageSmoothingQuality = "high";
  c.fillStyle = plate; c.beginPath(); c.roundRect(x, y, width, h + pad * 2, h * 0.22); c.fill();
  const fw = (first.width / first.height) * h, sw = (second.width / second.height) * h;
  c.drawImage(first, x + width - edge - fw, y + pad, fw, h);
  c.drawImage(second, x + edge, y + pad, sw, h);
  c.fillStyle = line; c.fillRect(x + edge + sw + gap / 2 - 1, y + pad * 1.5, 2, h - pad);
  c.restore();
  return h + pad * 2;
}
