// يرفع ملفّات صفحات المصحف إلى مجلد v4 في مكان ملفّات المصحف الحاليّ (bucket: mushaf). لا يحذف شيئاً ولا يمسّ غير v4.
// الاستعمال: node scripts/mushaf/upload.mjs <مجلد الملفّات>
import { readdir, readFile } from "node:fs/promises";

const dir = process.argv[2];
const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!base || !key) { console.error("✗ مفتاح التخزين غير مضبوط في أسرار GitHub (الأسماء: NEXT_PUBLIC_SUPABASE_URL وSUPABASE_SERVICE_ROLE_KEY)."); process.exit(1); }

const files = (await readdir(dir)).filter((f) => /^p\d{3}\.(json|woff2)$/.test(f)).sort();
if (files.length !== 1208) { console.error(`✗ العدد ${files.length} لا 1208`); process.exit(1); }

const failed = [];
async function put(name) {
  const body = await readFile(`${dir}/${name}`);
  for (let i = 0; i < 4; i++) {
    const res = await fetch(`${base}/storage/v1/object/mushaf/v4/${name}`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, apikey: key, "x-upsert": "true", "cache-control": "max-age=31536000", "content-type": name.endsWith("json") ? "application/json" : "font/woff2" },
      body,
    }).catch(() => null);
    if (res?.ok) return;
    if (i === 3) failed.push(`${name} (${res?.status ?? "شبكة"})`);
    await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
  }
}
const queue = [...files];
await Promise.all(Array.from({ length: 12 }, async () => { for (let f; (f = queue.shift()) && failed.length < 20;) await put(f); }));
if (failed.length) { console.error(`✗ لم يُرفع ${failed.length}: ${failed.slice(0, 5).join("، ")}`); process.exit(1); }

// تحقّقٌ من القراءة العامّة لعيّنة، وإذن المتصفّح بتحميل الخطّ.
for (const n of ["p001", "p351", "p604"])
  for (const ext of ["json", "woff2"]) {
    const res = await fetch(`${base}/storage/v1/object/public/mushaf/v4/${n}.${ext}`, { headers: { origin: "https://example.com" } });
    const same = res.ok && Buffer.from(await res.arrayBuffer()).equals(await readFile(`${dir}/${n}.${ext}`));
    if (!same) { console.error(`✗ ${n}.${ext} لا يُقرأ كما رُفع (${res.status})`); process.exit(1); }
    if (!res.headers.get("access-control-allow-origin")) { console.error("✗ المتصفّح لا يُؤذَن له بتحميل الخطّ"); process.exit(1); }
  }
console.log(`✓ رُفع ${files.length} ملفّاً إلى mushaf/v4`);
