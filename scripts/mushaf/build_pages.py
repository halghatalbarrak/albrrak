#!/usr/bin/env python3
"""يبني ملفّات صفحات المصحف (خطوط المجمع كلمةً كلمة، طبعة ١٤٤١) ويتحقّق منها، ولا يكتب نصّاً قرآنيّاً.

الاستعمال: python3 -I build_pages.py <مجلد الخطوط> <مجلد التخطيط> <ترحيل الأوجه.sql> <صفحات المصدر الثالث> <مجلد الناتج>
- الخطوط: ‎@tlawat/mushaf-fonts-qpc-v4 (نسخة QUL لخطوط المجمع V4، ملفٌّ لكلّ صفحة، بلا تعديل).
- التخطيط: ‎quran-qcf4 (الأسطر، ورقم الآية والكلمة لكلّ رسم).
- المصدر الثالث: صفحات hafs-tanzil-604 من open-quran-view، لعدّ كلمات كلّ آيةٍ وحده (لا يُنشر منه شيء).
يُطابَق المصدران رسماً برسمٍ بعرض كلّ كلمة، ثمّ أوّل آيةٍ وآخرها في كلّ صفحةٍ بجدول الأوجه عندنا.
أيّ اختلافٍ يوقف البناء برمز خروجٍ غير صفريّ، فلا يُرفع شيء.

الناتج لكلّ صفحة pNNN.json: {"p":3,"w":<عرض السطر بالـem>,"l":[سطر…]} والسطر:
  {"s":2}              عنوان سورة
  {"b":2}              بسملة السورة
  {"x":<عرضه>,"w":[[سورة,آية,كلمة,"رسم"],…]}   والكلمة 0 = علامة نهاية الآية، و-1 = علامة ربع الحزب، و-2 = علامة السجدة
"""
import json, os, re, shutil, sys
from collections import Counter
from fontTools.ttLib import TTFont

FONTS, LAYOUT, FACES_SQL, CHECK, OUT = sys.argv[1:6]
PAGES, AYAHS = 604, 6236
# ملفّ QUL لهذه الصفحة ينقصه رسم كلمة («24:19» الكلمة 2)، فيُستعمل لها خطّ المجمع الأصليّ كما هو.
ORIGINAL = {351}
SAJDA = {(7, 206), (13, 15), (16, 50), (17, 109), (19, 58), (22, 18), (22, 77), (25, 60),
         (27, 26), (32, 15), (38, 24), (41, 38), (53, 62), (84, 21), (96, 19)}
# كلمتان في خطّ المجمع وكلمةٌ في عدّ غيره (إملاءٌ فقط).
SPLIT = {(2, 181), (8, 6), (13, 37), (15, 7)}
MARK = 0.01  # عرض علامة الوقف (em): صفرٌ أو يكاد؛ تُرسم فوق ما قبلها

faces = {int(a): (int(b), int(c), int(d), int(e)) for a, b, c, d, e in
         re.findall(r"\((\d+),(\d+),(\d+),(\d+),(\d+)\)", open(FACES_SQL, encoding="utf8").read())}
errors, seen, cache, count, check = [], [], {}, Counter(), Counter()


def glyphs(path):
    """[(رمز، عرض بالـem)] لرسوم الخطّ بترتيبها."""
    if path not in cache:
        t = TTFont(path, lazy=True)
        cm, hm, u = t.getBestCmap(), t["hmtx"], t["head"].unitsPerEm
        cache[path] = [(c, hm[cm[c]][0] / u) for c in sorted(cm) if c >= 0xE000]
    return cache[path]


os.makedirs(OUT, exist_ok=True)
for p in range(1, PAGES + 1):
    page = json.load(open(f"{LAYOUT}/pages/{p:03d}.json", encoding="utf8"))
    flat = [w for l in page["lines"] for w in l["words"] if w["type"] in ("word", "end", "quarter")]
    keys = [tuple(map(int, w["verse_key"].split(":"))) for w in flat if w.get("verse_key")]
    if faces.get(p) != (*keys[0], *keys[-1]):
        errors.append(f"ص{p}: حدود الآيات تخالف جدول الأوجه")
    if keys != sorted(keys):
        errors.append(f"ص{p}: ترتيب الآيات مختلّ")
    seen += [k for i, k in enumerate(keys) if i == 0 or keys[i - 1] != k]

    # كلمات خطّ الصفحة (رمز 0xfb50 حشوٌ لا رسم) وعلاماتها، ثمّ مطابقتها بعرض رسوم التخطيط.
    original = f"{LAYOUT}/fonts-woff2/{flat[0]['font']}_W.woff2"
    font = original if p in ORIGINAL else f"{FONTS}/p{p}.woff2"
    lo, hi = flat[0]["code"], flat[-1]["code"]
    words = []
    for c, a in glyphs(font):
        if c == 0xFB50 or (p in ORIGINAL and not lo <= c <= hi):
            continue
        if a > MARK:
            words.append([chr(c), a])
        elif words:
            words[-1][0] += chr(c)
        else:
            errors.append(f"ص{p}: علامةٌ قبل أوّل كلمة")
    ref = dict(glyphs(original))
    if len(words) != len(flat):
        errors.append(f"ص{p}: {len(words)} رسماً و{len(flat)} كلمة")
        continue
    off = sum(w["type"] == "word" and abs(a - ref[w["code"]]) > 0.0005 for (_, a), w in zip(words, flat))
    if off:
        errors.append(f"ص{p}: {off} كلمةً لا يطابق عرضها")

    it, lines, last = iter(words), [], None
    for l in page["lines"]:
        row, x = [], 0.0
        for w in l["words"]:
            if w["type"] == "surah_header":
                lines.append({"s": w["sura"]})
            elif w["type"] == "bismillah":
                lines.append({"b": w["sura"]})
            else:
                g, a = next(it)
                x += a
                if w["type"] == "quarter":
                    row.append([0, 0, -1, g])
                else:
                    s, v = map(int, w["verse_key"].split(":"))
                    n = 0 if w["type"] == "end" else (last[1] + 1 if last and last[0] == (s, v) else 1)
                    if n:
                        last = ((s, v), n)
                    if n:
                        count[s, v] += 1
                    row.append([s, v, n, g])
        if row:
            lines.append({"x": round(x, 3), "w": row})
    # علامة السجدة آخر رسمٍ قبل نهاية آيتها، وليست كلمةً تُخطأ.
    cells = [c for l in lines for c in l.get("w", [])]
    for before, end in zip(cells, cells[1:]):
        if end[2] == 0 and (end[0], end[1]) in SAJDA:
            before[2] = -2
            count[end[0], end[1]] -= 1
    out = {"p": p, "w": round(max(l["x"] for l in lines if "x" in l), 3), "l": lines}
    json.dump(out, open(f"{OUT}/p{p:03d}.json", "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    shutil.copyfile(font, f"{OUT}/p{p:03d}.woff2")

for p in range(1, PAGES + 1):
    for l in json.load(open(f"{CHECK}/{p:03d}.json", encoding="utf8"))["lines"]:
        check.update((w["surah"], w["verse"]) for w in l["words"] if w["charType"] == "word")
for k in sorted(count):
    if count[k] != check[k] + (k in SPLIT):
        errors.append(f"{k[0]}:{k[1]}: {count[k]} كلمةً، وفي المصدر الثالث {check[k]}")

if len(faces) != PAGES or len(seen) != AYAHS or len(set(seen)) != AYAHS:
    errors.append(f"العدد: {len(faces)} وجهاً و{len(set(seen))} آية")
for e in errors:
    print("✗", e)
print(f"{'✗ لم يُعتمد' if errors else '✓ متطابق'}: {PAGES} صفحة، {len(set(seen))} آية، {sum(count.values())} كلمة، {len(errors)} اختلاف")
sys.exit(1 if errors else 0)
