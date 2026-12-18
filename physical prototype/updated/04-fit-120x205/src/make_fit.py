"""All tracker options re-done to fit the fixed 205 x 120 mm player board.

Run:  python make_fit.py         (from this folder)
Output: ../out/option-<n>_<slug>.png   (Earth, Water, Fire on a table, same scale)

Fire has 11 tokens (1 on the board at setup, 10 in supply). Bonus movement while 4 or
fewer are in supply = from 7 on the board; win at 11.

Where the space comes from (per option, printed on the overview):
  - covering the character art,
  - "tightening" the rules panel: rows that are pure empty space inside the rule boxes
    are cut out; text keeps its size,
  - scaling the rules panel (text gets smaller),
  - smaller tokens (25 mm instead of 28 mm).

Layers (rendered from Elemental_cards_120x205.psd with psd-tools):
  bg_<el>.png     art + rock background, no rules/name/badge
  rules_<el>.png  the rule boxes only, transparent
"""
import math, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent.parent / "02-token-slots" / "src"))
import make_concepts as mc  # icons, trophy, table, fonts  # noqa: E402

OUT = HERE.parent / "out"
OUT.mkdir(exist_ok=True)
mm, DPI = mc.mm, mc.DPI
W_MM, H_MM = 205.0, 120.0

# ------------------------------------------------------------------ game data
ICONS = {
    "forest":   {1: "move", 2: "move", 3: "win"},
    "mountain": {1: "move", 2: "move", 3: "move", 4: "move"},
    "lake":     {5: "fog"},
    "fire":     {7: "move", 8: "move", 9: "move", 10: "move", 11: "win"},
}
COUNT = {"forest": 3, "mountain": 4, "lake": 5, "fire": 11}
TRACKS = {"earth": ["forest", "mountain"], "water": ["lake"], "fire": ["fire"]}
PLACED = {"forest": 2, "mountain": 2, "lake": 3, "fire": 7}       # mid-game state shown
COLOR = {el: v["color"] for el, v in mc.ELEMENT.items()}

# ------------------------------------------------------------------ rules panel
RULES_X0, RULES_X1 = 1000, 2390          # px, board coords (300 dpi)
RULES_Y0, RULES_Y1 = 48, 1370
SKILLS_CY = mm(45.55)                    # centre of the ability row (badge height)
BADGE_DX = mm(76.6) - RULES_X0           # badge centre relative to the rules crop

def tighten(el, target_mm):
    """Cut empty rows out of the rules panel until it is target_mm tall (or as close as
    is safe). Returns (image, y_map, achieved_mm)."""
    img = Image.open(HERE / f"rules_{el}.png").convert("RGBA").crop((RULES_X0, RULES_Y0, RULES_X1, RULES_Y1))
    a = np.asarray(img).astype(int)
    same = np.zeros(a.shape[0], bool)
    same[1:] = np.abs(a[1:] - a[:-1]).max(axis=(1, 2)) <= 6
    runs, i = [], 0
    while i < len(same):
        if same[i]:
            j = i
            while j < len(same) and same[j]:
                j += 1
            runs.append((i, j)); i = j
        else:
            i += 1
    caps = [max(0, (j - i) - max(12, math.ceil((j - i) * 0.35))) for i, j in runs]
    need = max(0, img.height - mm(target_mm))
    total = sum(caps)
    take = min(need, total)
    drop = set()
    for (i, j), c in zip(runs, caps):
        k = round(take * c / total) if total else 0
        mid = (i + j) // 2
        drop.update(range(mid - k // 2, mid - k // 2 + k))
    keep = [y for y in range(img.height) if y not in drop]
    out = Image.fromarray(a[keep].astype(np.uint8), "RGBA")
    ymap = {old: new for new, old in enumerate(keep)}
    def map_y(y):  # y in rules-crop coords
        y = min(max(0, y), img.height - 1)
        while y not in ymap and y > 0:
            y -= 1
        return ymap.get(y, 0)
    return out, map_y, out.height * 25.4 / DPI

def place_rules(board, el, top_mm, bottom_mm, left_mm=None, right_mm=RULES_X1 * 25.4 / DPI):
    """Fit the rules panel between top_mm and bottom_mm (tighten first, then scale if
    still needed; also scale if it must fit between left_mm and right_mm).
    Returns a dict describing what was done, and puts the SPECIAL badge in line with
    the ability row."""
    target = bottom_mm - top_mm
    r, map_y, h = tighten(el, target)
    s = min(1.0, target / h)
    if left_mm is not None:
        s = min(s, (right_mm - left_mm) / (r.width * 25.4 / DPI))
    if s < 1:
        r = r.resize((round(r.width * s), round(r.height * s)), Image.LANCZOS)
    x = mm(right_mm) - r.width
    y = mm(top_mm) + (mm(target) - r.height) // 2
    board.alpha_composite(r, (x, y))
    # badge: same height as the abilities, left of the first ability box
    by = y + map_y(SKILLS_CY - RULES_Y0) * s
    bx = x + BADGE_DX * s
    badge = Image.open(mc.ASSETS / f"special_badge_{el}.png").convert("RGBA")
    bs = mm(16.2)
    badge = badge.resize((bs, bs), Image.LANCZOS)
    board.alpha_composite(badge, (round(bx - bs / 2), round(by - bs / 2)))
    native = (RULES_Y1 - RULES_Y0) * 25.4 / DPI
    return dict(scale=s, cut_mm=round(native - h, 1), badge=(bx * 25.4 / DPI, by * 25.4 / DPI))

NATIVE = (RULES_Y0 * 25.4 / DPI, RULES_Y1 * 25.4 / DPI)   # rules panel where the PSD has it

def board_for(el):
    return Image.open(HERE / f"bg_{el}.png").convert("RGBA")

def name_label(board, el, x_mm, y_mm):
    d = ImageDraw.Draw(board)
    d.text((mm(x_mm), mm(y_mm)), mc.ELEMENT[el]["name"], font=mc.F_NAME, fill=COLOR[el], anchor="lm",
           stroke_width=mm(0.5), stroke_fill=(15, 13, 16))

# ------------------------------------------------------------------ seats & tokens
def seat(board, x, y, tok, n, r_mm, col, content=(0, 0), orient="col", style="print"):
    d = ImageDraw.Draw(board)
    cx, cy, r = mm(x), mm(y), mm(r_mm)
    what = ICONS[tok].get(n)
    if style == "print":
        fill = mc.tint(col, 0.30) if what else mc.SEAT_BG
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill + (240,), outline=col if what else mc.FRAME, width=mm(0.4))
    else:  # two-layer well: floor + inner shadow
        shape = Image.new("L", board.size, 0)
        ImageDraw.Draw(shape).ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
        floor = mc.tint(col, 0.22 if what else 0.08, (14, 13, 16))
        board.paste(Image.new("RGBA", board.size, floor + (255,)), (0, 0), shape)
        wall = shape.filter(ImageFilter.GaussianBlur(mm(0.9)))
        inner = Image.composite(Image.eval(wall, lambda v: 255 - v), Image.new("L", board.size, 0), shape)
        board.alpha_composite(Image.merge("RGBA", (*[Image.new("L", board.size, 0)] * 3, inner.point(lambda v: min(255, v * 2)))))
        d.ellipse([cx - r - mm(0.4), cy - r - mm(0.4), cx + r + mm(0.4), cy + r + mm(0.4)], outline=(70, 60, 45), width=mm(0.4))
    ccx, ccy = cx + mm(content[0]), cy + mm(content[1])
    if what:
        icon = mc.reward(what, mm(5.2))
        if orient == "col":
            d.text((ccx, ccy - mm(2.6)), str(n), font=mc.F_NUM, fill=mc.GOLD, anchor="mm")
            mc.paste_center(board, icon, ccx, ccy + mm(2.4))
        else:
            d.text((ccx - mm(3.4), ccy), str(n), font=mc.F_NUM, fill=mc.GOLD, anchor="mm")
            mc.paste_center(board, icon, ccx + mm(3.0), ccy)
    else:
        d.text((ccx, ccy), str(n), font=mc.F_NUM, fill=mc.GOLD, anchor="mm")

def token_img(tok, d_mm):
    D, pad = mm(d_mm), mm(3)
    im = Image.new("RGBA", (D + 2 * pad,) * 2, (0, 0, 0, 0))
    c = pad + D // 2
    if tok in ("fire", "lake", "forest"):
        ImageDraw.Draw(im).ellipse([c - D // 2, c - D // 2 + mm(0.7), c + D // 2, c + D // 2 + mm(0.7)], fill=(40, 30, 25, 255))
        mc.paste_center(im, mc.icon(tok, D), c, c)
    else:
        art = mc.icon(tok, round(D * 0.95))
        edge = Image.new("RGBA", art.size, (40, 30, 25, 255)); edge.putalpha(art.getchannel("A"))
        mc.paste_center(im, edge, c, c + mm(0.7)); mc.paste_center(im, art, c, c)
    return im

def put_token(scene, x, y, tok, d_mm):
    t = token_img(tok, d_mm)
    sh = Image.new("RGBA", t.size, (0, 0, 0, 0))
    sh.putalpha(t.getchannel("A").point(lambda a: a * 0.55))
    mc.paste_center(scene, sh.filter(ImageFilter.GaussianBlur(mm(0.9))), mm(x + 0.9), mm(y + 1.2))
    mc.paste_center(scene, t, mm(x), mm(y))

# every scene has the same table margins so the overview lines up
M_SIDE, M_TOP, M_BOTTOM = 10.0, 34.0, 18.0

def scene(board, spots, d_mm, order="asc"):
    """spots: (x_mm, y_mm, tok, n) in board coords; tokens on seats n > PLACED."""
    sc = Image.new("RGBA", (mm(W_MM + 2 * M_SIDE), mm(H_MM + M_TOP + M_BOTTOM)), (255, 255, 255, 255))
    sc.alpha_composite(board, (mm(M_SIDE), mm(M_TOP)))
    live = [s for s in spots if s[3] > PLACED[s[2]]]
    live.sort(key=lambda s: -s[3])             # lower numbers end up on top
    for x, y, tok, n in live:
        put_token(sc, x + M_SIDE, y + M_TOP, tok, d_mm)
        if tok == "lake" and n == 5:
            put_token(sc, x + M_SIDE, y + M_TOP, "fog", d_mm * 0.92)
    return sc

def seq(el):
    """[(tok, n)] in track order."""
    return [(t, n) for t in TRACKS[el] for n in range(1, COUNT[t] + 1)]

def split_rows(el, first=6):
    if el == "fire":
        s = seq(el); return [s[:first], s[first:]]
    return [[(t, n) for n in range(1, COUNT[t] + 1)] for t in TRACKS[el]]

# ================================================================== options
INFO = {}   # option -> element -> notes (filled while rendering)

def opt1_marker(el):
    """Marker track in the art's text box (from 01-token-tracker)."""
    board = board_for(el)
    place_rules(board, el, *NATIVE)
    ov = Image.open(HERE.parent.parent / "01-token-tracker" / "out" / f"tracker_{el}_board-overlay.png").convert("RGBA")
    # the overlay also carries the badge at the native position: identical to place_rules'
    board.alpha_composite(ov)
    # marker cubes (8 mm) at the mid-game count
    track_x, icon_col, space, pitch, row_y = 5.0, 11.5, 10.0, 11.4, (97.0, 110.0)
    def pos(row, i, single=False):
        return track_x + icon_col + space / 2 + i * pitch, (sum(row_y) / 2 if single else row_y[row])
    marks = {"fire": [pos(1, 0)], "earth": [pos(0, 1), pos(1, 1)], "water": [pos(0, 2, True)]}[el]
    col = COLOR[el]
    d = ImageDraw.Draw(board)
    for x, y in marks:
        s, cx, cy = mm(4), mm(x), mm(y)
        dark = tuple(round(c * 0.6) for c in col)
        d.rectangle([cx - s + mm(0.8), cy - s + mm(1.2), cx + s + mm(0.8), cy + s + mm(1.2)], fill=(0, 0, 0, 120))
        d.rectangle([cx - s, cy - s + mm(1.2), cx + s, cy + s + mm(1.2)], fill=dark)
        d.rectangle([cx - s, cy - s, cx + s, cy + s], fill=col, outline=dark, width=mm(0.3))
    INFO.setdefault(1, {})[el] = "rules unchanged"
    return scene(board, [], 28)

def opt2_columns(el):
    board = board_for(el)
    info = place_rules(board, el, *NATIVE)
    R, pitch, xs = 14.8, 17.0, [16.5, 46.5]
    spots = []
    for ci, col in enumerate(split_rows(el)):
        for i, (tok, n) in enumerate(col):
            spots.append((xs[ci], 16.5 + i * pitch, tok, n))
    for x, y, tok, n in sorted(spots, key=lambda s: s[3]):
        seat(board, x, y, tok, n, R, COLOR[el], content=(0, -(R - pitch / 2)), orient="row")
    INFO.setdefault(2, {})[el] = "rules unchanged"
    return scene(board, spots, 28)

def opt3_bites(el):
    depth, R = 9.0, 14.8
    board = board_for(el)
    rows = split_rows(el)
    two = len(rows) > 1 and rows[1]
    info = place_rules(board, el, depth + 1.0, H_MM - (depth + 1.0 if two else 4.4))
    if not two:
        name_label(board, el, 6, 112)
    spots = []
    for ri, row in enumerate(rows):
        for i, (tok, n) in enumerate(row):
            x = 17.5 + i * 34
            if ri == 0:
                spots.append((x, depth - R, tok, n)); seat(board, x, depth - R, tok, n, R, COLOR[el], content=(0, R - depth / 2), orient="row")
            else:
                spots.append((x, H_MM - depth + R, tok, n)); seat(board, x, H_MM - depth + R, tok, n, R, COLOR[el], content=(0, -(R - depth / 2)), orient="row")
    INFO.setdefault(3, {})[el] = rules_note(info)
    return scene(board, spots, 28)

def grid_cells(cols_x, rows_y, skip):
    return [(x, y) for y in rows_y for x in cols_x if (x, y) != skip]

def opt4_grid25(el):
    """Full seats in a 3 x 4 grid on the art, 25 mm tokens. The SPECIAL badge takes the 12th cell."""
    D, R = 25.0, 13.3
    board = board_for(el)
    info = place_rules(board, el, *NATIVE)
    cols_x, rows_y = [15.25, 42.75, 70.25], [18.0, 45.5, 73.0, 100.5]
    cells = grid_cells(cols_x, rows_y, skip=(70.25, 45.5))
    if el == "earth":
        cells = [(15.25, 18), (42.75, 18), (70.25, 18), (15.25, 73), (42.75, 73), (15.25, 100.5), (42.75, 100.5)]
    spots = [(x, y, tok, n) for (x, y), (tok, n) in zip(cells, seq(el))]
    for x, y, tok, n in spots:
        seat(board, x, y, tok, n, R, COLOR[el])
    INFO.setdefault(4, {})[el] = "rules unchanged · 25 mm tokens"
    return scene(board, spots, D)

def opt5_fanned(el):
    band, R, pitch = 31.0, 14.8, 15.5
    board = board_for(el)
    # dark rail
    d = ImageDraw.Draw(board)
    d.rectangle([0, mm(H_MM - band), mm(W_MM), mm(H_MM)], fill=(24, 22, 26, 235))
    d.line([0, mm(H_MM - band), mm(W_MM), mm(H_MM - band)], fill=COLOR[el], width=mm(0.35))
    info = place_rules(board, el, 3.0, H_MM - band - 1.5)
    y = H_MM - band / 2
    spots, x = [], 4 + R
    for t in TRACKS[el]:
        for n in range(1, COUNT[t] + 1):
            spots.append((x, y, t, n)); x += pitch
        x += 28 - pitch + 8
    for sx, sy, tok, n in sorted(spots, key=lambda s: s[3]):
        seat(board, sx, sy, tok, n, R, COLOR[el], content=(-(R - pitch / 2), 0))
    INFO.setdefault(5, {})[el] = rules_note(info)
    return scene(board, spots, 28)

def opt6_table_row(el):
    strip = 5.0
    board = board_for(el)
    d = ImageDraw.Draw(board)
    d.rectangle([0, 0, mm(W_MM), mm(strip)], fill=(24, 22, 26, 255))
    d.line([0, mm(strip), mm(W_MM), mm(strip)], fill=mc.FRAME, width=mm(0.3))
    info = place_rules(board, el, strip + 1.0, H_MM - 4.0)
    name_label(board, el, 6, 112)
    col, pitch, R = COLOR[el], 16.5, 14.0
    spots, x = [], 4 + R
    for t in TRACKS[el]:
        for n in range(1, COUNT[t] + 1):
            spots.append((x, -R - 1.5, t, n)); x += pitch
        x += 28 - pitch + 8
    for sx, sy, tok, n in spots:
        what = ICONS[tok].get(n)
        lx = sx - (R - pitch / 2)
        if what:
            d.rounded_rectangle([mm(lx - 7), mm(0.6), mm(lx + 7), mm(strip - 0.6)], radius=mm(1.2),
                                fill=mc.tint(col, 0.35, mc.PANEL), outline=col, width=mm(0.25))
            d.text((mm(lx - 2.6), mm(strip / 2)), str(n), font=mc.F_NUM, fill=mc.GOLD, anchor="mm")
            mc.paste_center(board, mc.reward(what, mm(3.6)), mm(lx + 3), mm(strip / 2))
        else:
            d.text((mm(lx), mm(strip / 2)), str(n), font=mc.F_NUM, fill=mc.GOLD, anchor="mm")
    INFO.setdefault(6, {})[el] = rules_note(info)
    return scene(board, spots, 28)

def opt7_notches(el):
    """Die-cut notches in the top (and bottom) edge, 10 mm deep; label under each notch."""
    nr, depth, label = 14.6, 10.0, 5.0
    board = board_for(el)
    rows = split_rows(el)
    two = len(rows) > 1 and rows[1]
    band = depth + label + 0.5
    info = place_rules(board, el, band + 0.5, H_MM - (band + 0.5 if two else 4.4))
    if not two:
        name_label(board, el, 6, 112)
    alpha = board.getchannel("A")
    ad, d = ImageDraw.Draw(alpha), ImageDraw.Draw(board)
    col, spots = COLOR[el], []
    for ri, row in enumerate(rows):
        for i, (tok, n) in enumerate(row):
            x = 17.5 + i * 34
            cy = depth - nr if ri == 0 else H_MM - depth + nr
            spots.append((x, cy, tok, n))
            r = mm(nr)
            ad.ellipse([mm(x) - r, mm(cy) - r, mm(x) + r, mm(cy) + r], fill=0)
            d.ellipse([mm(x) - r - mm(0.5), mm(cy) - r - mm(0.5), mm(x) + r + mm(0.5), mm(cy) + r + mm(0.5)],
                      outline=(10, 9, 11), width=mm(0.8))
            ly = depth + label / 2 if ri == 0 else H_MM - depth - label / 2
            what = ICONS[tok].get(n)
            if what:
                d.rounded_rectangle([mm(x - 7.5), mm(ly - 2.4), mm(x + 7.5), mm(ly + 2.4)], radius=mm(1.2),
                                    fill=mc.tint(col, 0.35, mc.PANEL), outline=col, width=mm(0.25))
                d.text((mm(x - 3), mm(ly)), str(n), font=mc.F_NUM, fill=mc.GOLD, anchor="mm")
                mc.paste_center(board, mc.reward(what, mm(3.8)), mm(x + 3.2), mm(ly))
            else:
                d.rounded_rectangle([mm(x - 4), mm(ly - 2.4), mm(x + 4), mm(ly + 2.4)], radius=mm(1.2),
                                    fill=mc.PANEL, outline=mc.FRAME, width=mm(0.25))
                d.text((mm(x), mm(ly)), str(n), font=mc.F_NUM, fill=mc.GOLD, anchor="mm")
    board.putalpha(alpha)
    INFO.setdefault(7, {})[el] = rules_note(info)
    return scene(board, spots, 28)

def opt8_wells(el):
    """Two-layer board: 28 mm wells in a 3 x 4 grid on the art; the badge takes the 12th cell.
    Rules panel scaled slightly to make room for the third column."""
    R = 14.6
    board = board_for(el)
    cols_x, rows_y = [15.5, 45.0, 74.5], [15.75, 45.25, 74.75, 104.25]
    info = place_rules(board, el, *NATIVE, left_mm=74.5 + R + 1.0 + 0.0)
    cells = grid_cells(cols_x, rows_y, skip=(74.5, 45.25))
    if el == "earth":
        cells = [(15.5, 15.75), (45.0, 15.75), (74.5, 15.75), (15.5, 74.75), (45.0, 74.75), (15.5, 104.25), (45.0, 104.25)]
    spots = [(x, y, tok, n) for (x, y), (tok, n) in zip(cells, seq(el))]
    for x, y, tok, n in spots:
        seat(board, x, y, tok, n, R, COLOR[el], style="well")
    INFO.setdefault(8, {})[el] = rules_note(info)
    return scene(board, spots, 28)

def opt9_deep_bites(el):
    """Like 3 (edge bites), but half of each token lies on the board, and a label under each
    seat shows the number and reward, so it stays readable while the token covers the seat."""
    depth, R, label = 14.0, 14.8, 5.0
    board = board_for(el)
    rows = split_rows(el)
    two = len(rows) > 1 and rows[1]
    band = depth + label + 1.0
    info = place_rules(board, el, band + 0.5, H_MM - (band + 0.5 if two else 4.4))
    if not two:
        name_label(board, el, 6, 112)
    d, col, spots = ImageDraw.Draw(board), COLOR[el], []
    for ri, row in enumerate(rows):
        for i, (tok, n) in enumerate(row):
            x = 17.5 + i * 34
            top = ri == 0
            cy = depth - R if top else H_MM - depth + R
            spots.append((x, cy, tok, n))
            seat(board, x, cy, tok, n, R, col, content=(0, (R - depth / 2) if top else -(R - depth / 2)), orient="row")
            ly = depth + 0.6 + label / 2 if top else H_MM - depth - 0.6 - label / 2
            what = ICONS[tok].get(n)
            if what:
                d.rounded_rectangle([mm(x - 7.5), mm(ly - 2.5), mm(x + 7.5), mm(ly + 2.5)], radius=mm(1.2),
                                    fill=mc.tint(col, 0.35, mc.PANEL), outline=col, width=mm(0.25))
                d.text((mm(x - 3), mm(ly)), str(n), font=mc.F_NUM, fill=mc.GOLD, anchor="mm")
                mc.paste_center(board, mc.reward(what, mm(3.8)), mm(x + 3.2), mm(ly))
            else:
                d.rounded_rectangle([mm(x - 4), mm(ly - 2.5), mm(x + 4), mm(ly + 2.5)], radius=mm(1.2),
                                    fill=mc.PANEL, outline=mc.FRAME, width=mm(0.25))
                d.text((mm(x), mm(ly)), str(n), font=mc.F_NUM, fill=mc.GOLD, anchor="mm")
    INFO.setdefault(9, {})[el] = rules_note(info)
    return scene(board, spots, 28)

def rules_note(info):
    parts = []
    if info["cut_mm"] > 0.5:
        parts.append(f"rules tightened {info['cut_mm']:g} mm")
    if info["scale"] < 0.995:
        parts.append(f"rules text {round(info['scale'] * 100)} %")
    return " · ".join(parts) or "rules unchanged"

OPTIONS = [
    (1, "marker-track", opt1_marker), (2, "columns-on-art", opt2_columns), (3, "edge-bites", opt3_bites),
    (4, "seat-grid-25mm", opt4_grid25), (5, "fanned-rail", opt5_fanned), (6, "table-row", opt6_table_row),
    (7, "notches", opt7_notches), (8, "two-layer-wells", opt8_wells), (9, "deep-edge-bites", opt9_deep_bites),
]

def main():
    for old in OUT.glob("option-*.png"):
        old.unlink()
    for num, slug, fn in OPTIONS:
        scenes = [fn(el) for el in ("fire", "earth", "water")]
        gap = mm(6)
        sheet = Image.new("RGB", (scenes[0].width, sum(s.height for s in scenes) + gap * 2), (16, 15, 18))
        y = 0
        for s in scenes:
            sheet.paste(s.convert("RGB"), (0, y)); y += s.height + gap
        sheet = sheet.resize((sheet.width // 2, sheet.height // 2), Image.LANCZOS)
        sheet.save(OUT / f"option-{num}_{slug}.png", dpi=(150, 150))
        print(num, slug, INFO.get(num))

if __name__ == "__main__":
    main()
