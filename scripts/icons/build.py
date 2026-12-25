"""أيقونات التطبيق وشاشات الفتح وطبقات المقدّمة، من public/png/logo.png وحده.
التشغيل: python3 scripts/icons/build.py  (يحتاج Pillow و numpy)"""
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public/icons"
BG = (0xFA, 0xF7, 0xF2)
OUT.mkdir(exist_ok=True)

logo = Image.open(ROOT / "public/png/logo.png").convert("RGBA")
rows = np.flatnonzero((np.array(logo)[..., 3] > 40).any(1))
# الأسطر مفصولةٌ بفراغ: الشعار، ثمّ الاسم، ثمّ «حفظه الله».
cuts = np.flatnonzero(np.diff(rows) > 12) + 1
symbol_rows, name_rows, prayer_rows = [(int(r[0]), int(r[-1]) + 1) for r in np.split(rows, cuts)]


def part(span):
    piece = logo.crop((0, span[0], logo.width, span[1]))
    return piece.crop(piece.getbbox())


symbol = part(symbol_rows)
FILL = 0.60


def on_bg(size, height):
    canvas = Image.new("RGB", size, BG)
    mark = symbol.resize((round(symbol.width * height / symbol.height), height), Image.LANCZOS)
    canvas.paste(mark, ((size[0] - mark.width) // 2, (size[1] - height) // 2), mark)
    return canvas


for name, side in [("icon-192", 192), ("icon-512", 512), ("apple-180", 180), ("maskable-192", 192), ("maskable-512", 512)]:
    # القصّ الدائريّ يُبقي 80% من العرض، والشعار بهذا الحجم داخله كلّه.
    on_bg((side, side), round(side * FILL)).save(OUT / f"{name}.png", optimize=True)

# آيفون لا يرسم شاشة الفتح من manifest: صورةٌ لكلّ مقاس (يطابقها src/lib/app-open.ts).
PHONES = [(320, 568, 2), (375, 667, 2), (414, 736, 3), (375, 812, 3), (414, 896, 2), (414, 896, 3), (390, 844, 3), (428, 926, 3),
          (393, 852, 3), (430, 932, 3), (402, 874, 3), (420, 912, 3), (440, 956, 3), (768, 1024, 2), (810, 1080, 2), (820, 1180, 2), (834, 1112, 2), (834, 1194, 2), (1024, 1366, 2)]
for w, h, dpr in PHONES:
    on_bg((w * dpr, h * dpr), 160 * dpr).quantize(64).save(OUT / f"open-{w * dpr}x{h * dpr}.png", optimize=True)

# طبقات المقدّمة: الرماديّ والذهبيّ بحجم الشعار نفسه، والاسم، والدعاء.
rgba = np.array(symbol)
warm = rgba[..., 0].astype(int) - rgba[..., 2]
solid = rgba[..., 3] > 200
gold, gray = solid & (warm > 60), solid & (warm < 40) & (rgba[..., 0] < 150)
# حافّة كلّ لونٍ (بكسلاتٌ مخلوطة) تتبع أقرب لونٍ صريحٍ إليها، فلا يبقى خيالُ الذهبيّ في طبقة الرماديّ.
for _ in range(6):
    free = ~(gold | gray)
    grow = lambda m: m | np.roll(m, 1, 0) | np.roll(m, -1, 0) | np.roll(m, 1, 1) | np.roll(m, -1, 1)
    gold, gray = gold | (free & grow(gold)), gray | (free & grow(gray) & ~grow(gold))
for name, keep in [("arches", ~gold), ("gold", gold)]:
    layer = rgba.copy()
    layer[..., 3] = np.where(keep, layer[..., 3], 0)
    Image.fromarray(layer).save(OUT / f"{name}.webp", quality=88, method=6)
part(name_rows).save(OUT / "name.webp", quality=88, method=6)
part(prayer_rows).save(OUT / "prayer.webp", quality=88, method=6)
