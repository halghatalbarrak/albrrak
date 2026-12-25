// نوع الصورة وأبعادها وشفافيتها من بايتاتها نفسها، لا من اسمها ولا ممّا يقوله المتصفّح.
export interface ImageInfo { type: "image/png" | "image/jpeg" | "image/webp"; ext: "png" | "jpg" | "webp"; width: number; height: number; alpha: boolean }

export function readImageInfo(b: Buffer): ImageInfo | null {
  try {
    return png(b) ?? webp(b) ?? jpeg(b);
  } catch {
    return null; // ملفٌّ مبتور
  }
}

const tag = (b: Buffer, at: number) => b.toString("latin1", at, at + 4);
const u24 = (b: Buffer, at: number) => b.readUIntLE(at, 3);

function png(b: Buffer): ImageInfo | null {
  if (b.readUInt32BE(0) !== 0x89504e47 || tag(b, 12) !== "IHDR") return null;
  const color = b[25]!;
  let alpha = color === 4 || color === 6;
  for (let at = 8; !alpha && at + 8 <= b.length && tag(b, at + 4) !== "IDAT"; at += 12 + b.readUInt32BE(at)) alpha = tag(b, at + 4) === "tRNS";
  return { type: "image/png", ext: "png", width: b.readUInt32BE(16), height: b.readUInt32BE(20), alpha };
}

function webp(b: Buffer): ImageInfo | null {
  if (tag(b, 0) !== "RIFF" || tag(b, 8) !== "WEBP") return null;
  const of = (width: number, height: number, alpha: boolean): ImageInfo => ({ type: "image/webp", ext: "webp", width, height, alpha });
  switch (tag(b, 12)) {
    case "VP8X": return of(u24(b, 24) + 1, u24(b, 27) + 1, (b[20]! & 0x10) !== 0);
    case "VP8L": { const bits = b.readUInt32LE(21); return of((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1, ((bits >>> 28) & 1) === 1); }
    case "VP8 ": return of(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff, false);
    default: return null;
  }
}

function jpeg(b: Buffer): ImageInfo | null {
  if (b.readUInt16BE(0) !== 0xffd8) return null;
  for (let at = 2; at + 9 < b.length; at += 2 + b.readUInt16BE(at + 2)) {
    while (b[at + 1] === 0xff) at++; // حشو
    if (b[at] !== 0xff) return null;
    const m = b[at + 1]!;
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { type: "image/jpeg", ext: "jpg", width: b.readUInt16BE(at + 7), height: b.readUInt16BE(at + 5), alpha: false };
  }
  return null;
}
