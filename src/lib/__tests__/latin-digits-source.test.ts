import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

// حارس: لا رقم عربيّ في نصٍّ مكتوبٍ في الموقع، ولا تاريخ عربيّ بلا «nu-latn». التعليقات خارجه.

const ROOT = join(__dirname, "../..");
/** المحوّل نفسه. */
const SKIP = ["lib/digits.ts"];
const files = readdirSync(ROOT, { recursive: true, encoding: "utf8" })
  .map((f) => f.replaceAll("\\", "/"))
  .filter((f) => /\.tsx?$/.test(f) && !f.includes("__tests__") && !SKIP.includes(f));

function texts(file: string): string[] {
  const source = readFileSync(join(ROOT, file), "utf8");
  if (!/[٠-٩۰-۹٪]|"ar/.test(source)) return [];
  const out: string[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isStringLiteralLike(n) || ts.isJsxText(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) out.push(n.text);
    ts.forEachChild(n, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return out;
}

describe("الأرقام الإنجليزيّة في نصوص الموقع كلّها", () => {
  const all = files.flatMap((f) => texts(f).map((t) => ({ f, t })));

  it("لا رقم عربيّ في أيّ نصّ", () => {
    expect(files.length).toBeGreaterThan(300);
    expect(all.filter(({ t }) => /[٠-٩۰-۹٪]/.test(t)).map(({ f, t }) => `${f}: ${t.slice(0, 60)}`)).toEqual([]);
  });

  it("كلّ تنسيقٍ عربيٍّ للتاريخ يطلب الأرقام الإنجليزيّة", () => {
    expect(all.filter(({ t }) => /^ar-(SA|EG|u)/.test(t) && !t.includes("nu-latn")).map(({ f, t }) => `${f}: ${t}`)).toEqual([]);
    for (const f of files) expect(readFileSync(join(ROOT, f), "utf8"), f).not.toMatch(/toLocale\w*String\(("ar"|\))/);
  });
});
