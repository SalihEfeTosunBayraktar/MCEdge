# Q359: builds the test fonts of the font checks from MCEdge's own preview font (config/gui-font.json, an original font
# made by tools/gui-font.py), so no third-party font is needed (see LICENSE.txt here):
#   mcedge_dots.ttf     a TrueType font: every pixel of a glyph is a round dot, unmistakable next to the game's font
#   mcedge_slant.png    a bitmap font: a 16 x 16 grid of 8 x 8 cells, cell n is code point n, the glyphs slanted
#   py -3 tools/codegen-test/fonts/make-fonts.py
import json
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from PIL import Image

HERE = Path(__file__).parent
GLYPHS = json.loads((HERE / "../../../config/gui-font.json").read_text(encoding="utf8"))["glyphs"]
PX = 100  # font units per pixel; rows 0-6 stand above the baseline, row 7 below it


def name_of(ch):
    return "space" if ch == " " else f"uni{ord(ch):04X}"


def dots(rows):
    pen = TTGlyphPen(None)
    r = 42
    k = 17  # octagon corner cut
    for y, row in enumerate(rows):
        for x, c in enumerate(row):
            if c != "#":
                continue
            cx, cy = x * PX + PX // 2, (6 - y) * PX + PX // 2
            pts = [(cx - r + k, cy - r), (cx + r - k, cy - r), (cx + r, cy - r + k), (cx + r, cy + r - k),
                   (cx + r - k, cy + r), (cx - r + k, cy + r), (cx - r, cy + r - k), (cx - r, cy - r + k)]
            pen.moveTo(pts[0])
            for p in reversed(pts[1:]):
                pen.lineTo(p)
            pen.closePath()
    return pen.glyph()


def ttf():
    chars = sorted(GLYPHS)
    order = [".notdef"] + [name_of(c) for c in chars]
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap({ord(c): name_of(c) for c in chars})
    empty = TTGlyphPen(None)
    glyphs = {".notdef": empty.glyph()}
    metrics = {".notdef": (500, 0)}
    for c in chars:
        glyphs[name_of(c)] = dots(GLYPHS[c])
        metrics[name_of(c)] = ((len(GLYPHS[c][0]) + 1) * PX, 0)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=800, descent=-200)
    fb.setupNameTable({"familyName": "MCEdge Dots", "styleName": "Regular",
                       "copyright": "MCEdge test font, generated from config/gui-font.json; GPL-3.0-or-later like MCEdge"})
    fb.setupOS2(sTypoAscender=800, sTypoDescender=-200, usWinAscent=800, usWinDescent=200)
    fb.setupPost()
    fb.save(str(HERE / "mcedge_dots.ttf"))


def bitmap():
    img = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    for ch, rows in GLYPHS.items():
        code = ord(ch)
        if code > 255:
            continue
        ox, oy = (code % 16) * 8, (code // 16) * 8
        for y, row in enumerate(rows):
            slant = (6 - y) // 3 if y < 7 else 0
            for x, c in enumerate(row):
                if c == "#" and x + slant < 8:
                    img.putpixel((ox + x + slant, oy + y), (255, 255, 255, 255))
    img.save(HERE / "mcedge_slant.png")


ttf()
bitmap()
print("wrote", HERE / "mcedge_dots.ttf", HERE / "mcedge_slant.png")
