import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type EmbeddedPostgres from "embedded-postgres";

// إعدادٌ عامٌّ لـvitest: يُشعِل Postgres مدمجًا **محليًّا مؤقّتًا** (لا Docker/WSL، لا
// إنترنت، لا مساس بـbarrak-v2)، يطبّق كل الترحيلات عليه، ثم يُطفئه ويمسح بياناته بعد
// كل التشغيلات. القاعدة على localhost فيقبلها صمّام الأمان في testing/helpers تلقائيًّا.

const PORT = 54329;
const DB = "albrrak_test";
const URL = `postgresql://postgres:postgres@localhost:${PORT}/${DB}`;

let pg: InstanceType<typeof EmbeddedPostgres> | undefined;
let dataDir: string | undefined;

export default async function () {
  // embedded-postgres يضيف مستمعَين يفسدان رمز الخروج: beforeExit يُنهي العمليّة برمز ٠ فيظهر الفحص
  // ناجحاً ولو سقطت اختبارات، وexit يرمي خطأً (done is not a function) فيفشل ولو نجحت كلّها.
  // نزيل ما أضافه وحده؛ والإطفاء يتولّاه teardown أدناه.
  const events = ["beforeExit", "exit"] as const;
  const before = new Set(events.flatMap((e) => process.listeners(e as "exit")));
  const { default: Postgres } = await import("embedded-postgres");
  for (const e of events) for (const l of process.listeners(e as "exit")) if (!before.has(l)) process.off(e, l);

  dataDir = mkdtempSync(path.join(tmpdir(), "albrrak-pg-"));
  pg = new Postgres({
    databaseDir: dataDir,
    user: "postgres",
    password: "postgres",
    port: PORT,
    persistent: false, // يُمسح عند الإطفاء — قاعدةٌ عابرة
    // ترميز UTF8 صراحةً: initdb على Windows العربيّ يختار WIN1256 افتراضًا، فتفشل
    // ترحيلاتٌ فيها حروف UTF-8 (═). C locale مع UTF8 تركيبةٌ صحيحة (كما في CI).
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase(DB);

  // تطبيق الترحيلات على القاعدة المحلية (لا على أي قاعدةٍ بعيدة).
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: URL, DIRECT_URL: URL },
  });

  // teardown — يُطفئ القاعدة ويمسح مجلّد بياناتها المؤقّت.
  return async () => {
    try { await pg?.stop(); } catch { /* تجاهل */ }
    if (dataDir) { try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* تجاهل */ } }
  };
}
