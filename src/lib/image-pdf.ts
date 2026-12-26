// ملفّ PDF صفحاته صور JPEG كما هي: يطابق المعروض تماماً، ويُصنع في جهاز القارئ بلا خدمةٍ ولا مكتبة.

export interface PdfPage { jpeg: Uint8Array; /** أبعاد الصورة بالبكسل. */ width: number; height: number }

/** `pageWidth`: عرض الصفحة بالنقاط، والارتفاع بنسبة الصورة. */
export function imagePdf(pages: readonly PdfPage[], pageWidth = 540): Uint8Array {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], offsets: number[] = [];
  let size = 0;
  const put = (x: string | Uint8Array) => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); size += b.length; };
  const object = (n: number, head: string, body?: Uint8Array) => {
    offsets[n] = size;
    put(`${n} 0 obj\n${head}\n`);
    if (body) { put("stream\n"); put(body); put("\nendstream\n"); }
    put("endobj\n");
  };
  put("%PDF-1.4\n");
  put(new Uint8Array([37, 226, 227, 207, 211, 10])); // الملفّ ثنائيّ
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`);
  pages.forEach((p, i) => {
    const n = 3 + i * 3, h = Math.round((pageWidth * p.height * 100) / p.width) / 100;
    const draw = enc.encode(`q ${pageWidth} 0 0 ${h} 0 0 cm /P Do Q`);
    object(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${h}] /Resources << /XObject << /P ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    object(n + 1, `<< /Length ${draw.length} >>`, draw);
    object(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
  });
  const xref = size, count = 3 + pages.length * 3;
  put(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
