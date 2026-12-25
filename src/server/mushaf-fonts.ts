import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

import { PAGE_COUNT } from "@/lib/mushaf/pages";
import { verr } from "./errors";

// خطوط مجمع الملك فهد لصفحات المصحف: تُنسخ مرّةً واحدة إلى مكان ملفّات المصحف (bucket: mushaf، المجلد v4) من حزمتها
// المنشورة بنسختها وبصمتها المثبَّتتين، بلا تعديل. أوّل من يفتح صفحةً لم تُنسخ يجهّزها وما حولها، ثمّ تُقرأ من التخزين
// مباشرةً. الشروط في LICENSES.md، وسلامة التخطيط يتحقّق منها .github/workflows/mushaf-fonts.yml.

const REGISTRY = "https://registry.npmjs.org";
const FONTS = { url: `${REGISTRY}/@tlawat/mushaf-fonts-qpc-v4/-/mushaf-fonts-qpc-v4-1.20260912.0.tgz`, sha256: "af5953849cdfd95f7056ce29c120bb6aa29ea3a5ac43db55aee042bfb66f715d" };
/** صفحة 351 ينقص خطَّها في الحزمة الأولى رسمُ كلمة، فتؤخذ من خطّ المجمع الأصليّ. */
const ORIGINAL = { url: `${REGISTRY}/quran-qcf4/-/quran-qcf4-1.1.0.tgz`, sha256: "59ebe0b551f4948d4143970d88abd1dc05339a766ce76ea669455196efdd1207", page: 351, path: "package/fonts-woff2/QCF4_Hafs_27_W.woff2" };
const BATCH = 40;

const fileOf = (page: number) => `p${String(page).padStart(3, "0")}.woff2`;

/** ملفّات أرشيف tar (ustar) المطلوبة وحدها. */
export function untar(tar: Buffer, want: ReadonlySet<string>): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
    const text = (from: number, len: number) => tar.toString("utf8", at + from, at + from + len).replace(/\0.*$/s, "");
    const size = parseInt(text(124, 12).trim(), 8) || 0;
    const name = [text(345, 155), text(0, 100)].filter(Boolean).join("/");
    if (want.has(name)) out.set(name, tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

async function pack({ url, sha256 }: { url: string; sha256: string }, want: string[]): Promise<Map<string, Buffer>> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`mushaf-font-source ${res.status}`);
  const tgz = Buffer.from(await res.arrayBuffer());
  if (createHash("sha256").update(tgz).digest("hex") !== sha256) throw new Error("mushaf-font-source sha256");
  return untar(gunzipSync(tgz), new Set(want));
}

/** ينسخ خطّ الصفحة وما في دفعتها ممّا لم يُنسخ. لا يستبدل ملفّاً قائماً. */
export async function prepareFonts(page: unknown): Promise<{ added: number }> {
  if (typeof page !== "number" || !Number.isInteger(page) || page < 1 || page > PAGE_COUNT) throw verr("invalidPosition");
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error("storage-not-configured");
  const from = Math.floor((page - 1) / BATCH) * BATCH + 1;
  const batch = Array.from({ length: Math.min(BATCH, PAGE_COUNT - from + 1) }, (_, i) => from + i);
  const here = await Promise.all(batch.map(async (p) => (await fetch(`${base}/storage/v1/object/public/mushaf/v4/${fileOf(p)}`, { method: "HEAD", cache: "no-store" })).ok));
  const missing = batch.filter((_, i) => !here[i]);
  if (!missing.length) return { added: 0 };

  const path = (p: number) => (p === ORIGINAL.page ? ORIGINAL.path : `package/fonts/p${p}.woff2`);
  const files = await pack(FONTS, missing.map(path));
  if (missing.includes(ORIGINAL.page)) for (const [name, file] of await pack(ORIGINAL, [ORIGINAL.path])) files.set(name, file);

  await Promise.all(missing.map(async (p) => {
    const file = files.get(path(p));
    if (!file) throw new Error(`mushaf-font-missing ${p}`);
    const res = await fetch(`${base}/storage/v1/object/mushaf/v4/${fileOf(p)}`, {
      method: "POST",
      headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "font/woff2", "cache-control": "max-age=31536000", "x-upsert": "false" },
      body: new Uint8Array(file),
    });
    // سبق إليه طلبٌ آخر في اللحظة نفسها.
    if (!res.ok && res.status !== 409 && !/duplicate|exists/i.test(await res.text())) throw new Error(`mushaf-font-upload ${res.status}`);
  }));
  return { added: missing.length };
}
