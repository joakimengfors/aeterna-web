"""Concepts where the supply tokens themselves sit on numbered seats.

Run:  python make_concepts.py        (from this folder)
Output: ../out/concept-<id>_<name>.png   (all three boards, mid-game, on a table)

How a seat works (same in every concept):
  - The seats hold your supply. Seat N is printed with what is true once N tokens are on
    the main board.
  - Take tokens in seat order (1, 2, 3 ...). The seat you just emptied shows what is now
    active (footprints = bonus movement, trophy = win, fog = place the second Fog).
  - A token that comes back goes into the highest-numbered empty seat.
  - Setup: tokens already on the main board leave their seats empty (Fire 1, Mountain 1, Lake 1).

Uses the board renders, icons and fonts from ../../01-token-tracker/src.
"""
import math, random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = Path(__file__).parent
ASSETS = HERE.parent.parent / "01-token-tracker" / "src"
OUT = HERE.parent / "out"
OUT.mkdir(exist_ok=True)

DPI = 300
def mm(v): return round(v * DPI / 25.4)

TOKEN_D = 28.0               # physical token diameter (estimated from the photo)
TOKEN_R = TOKEN_D / 2
SEAT_R = TOKEN_R + 0.8       # printed seat is a little larger than the token
BOARD = (205.0, 120.0)
PREVIEW_SCALE = 0.5          # previews saved at 150 dpi

GOLD = (242, 196, 90)
FRAME = (120, 104, 72)
PANEL = (28, 26, 30)
SEAT_BG = (20, 18, 22)

ELEMENT = {
    "earth": dict(name="Kaijom",   color=(141, 198, 63)),
    "water": dict(name="Nitsuji",  color=(80, 190, 245)),
    "fire":  dict(name="Krakatoa", color=(255, 140, 40)),
}
# what each seat shows when it is empty
ICONS = {
    "forest":   {1: "move", 2: "move", 3: "win"},
    "mountain": {1: "move", 2: "move", 3: "move", 4: "move"},
    "lake":     {5: "fog"},
    "fire":     {8: "move", 9: "move", 10: "move", 11: "move", 12: "win"},
}
TRACKS = {  # (token, seats)
    "earth": [("forest", 3), ("mountain", 4)],
    "water": [("lake", 5)],
    "fire":  [("fire", 12)],
}
# mid-game state shown in the previews: how many are on the main board
PLACED = {"forest": 2, "mountain": 2, "lake": 3, "fire": 8}

BADGE_CENTER = (76.6, 45.55)
BADGE_MM = 16.2

F_NUM = ImageFont.truetype(str(ASSETS / "fonts/Montserrat-Bold.ttf"), mm(3.3))
F_NAME = ImageFont.truetype(str(ASSETS / "fonts/Montserrat-Bold.ttf"), mm(5.6))
F_TITLE = ImageFont.truetype(str(ASSETS / "fonts/Montserrat-Bold.ttf"), mm(7))
F_SUB = ImageFont.truetype(str(ASSETS / "fonts/Montserrat-SemiBold.ttf"), mm(4))

# ------------------------------------------------------------------ assets
_cache = {}
def icon(name, size_px):
    key = (name, size_px)
    if key not in _cache:
        files = {"move": "move.png", "fog": "fog_hi.png", "lake": "lake_hi.png",
                 "fire": "fire_hi.png", "forest": "forest_hi.png", "mountain": "mountain_hi.png"}
        im = Image.open(ASSETS / "icons" / files[name]).convert("RGBA")
        im = im.crop(im.getbbox())
        s = size_px / max(im.size)
        _cache[key] = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
    return _cache[key]

def trophy(size_px):
    S = size_px * 4
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    g, dk, w = (247, 190, 40), (205, 140, 20), S
    d.ellipse([w*0.08, w*0.12, w*0.40, w*0.46], outline=dk, width=round(w*0.06))
    d.ellipse([w*0.60, w*0.12, w*0.92, w*0.46], outline=dk, width=round(w*0.06))
    d.pieslice([w*0.22, -w*0.30, w*0.78, w*0.62], 0, 180, fill=g)
    d.rectangle([w*0.22, w*0.06, w*0.78, w*0.17], fill=g)
    d.rectangle([w*0.45, w*0.58, w*0.55, w*0.76], fill=dk)
    d.rounded_rectangle([w*0.28, w*0.76, w*0.72, w*0.92], radius=w*0.03, fill=g)
    cx, cy, R, r = w*0.5, w*0.28, w*0.11, w*0.045
    d.polygon([(cx + (R if i % 2 == 0 else r) * math.cos(-math.pi/2 + i*math.pi/5),
                cy + (R if i % 2 == 0 else r) * math.sin(-math.pi/2 + i*math.pi/5)) for i in range(10)],
              fill=(255, 250, 230))
    return im.resize((size_px, size_px), Image.LANCZOS)

def reward(what, size_px):
    return trophy(round(size_px * 1.05)) if what == "win" else icon(what, size_px)

def paste_center(dst, im, cx, cy):
    dst.alpha_composite(im, (round(cx - im.width / 2), round(cy - im.height / 2)))

def tint(c, k, base=SEAT_BG):
    return tuple(round(base[i] + (c[i] - base[i]) * k) for i in range(3))

# ------------------------------------------------------------------ boards
def base(el):
    return Image.open(ASSETS / f"base_{el}.png").convert("RGBA")

def add_badge(img, el, oy=0.0):
    b = Image.open(ASSETS / f"special_badge_{el}.png").convert("RGBA").resize((mm(BADGE_MM),) * 2, Image.LANCZOS)
    paste_center(img, b, mm(BADGE_CENTER[0]), mm(BADGE_CENTER[1] + oy))

def add_name_box(img, el, oy=0.0):
    col = ELEMENT[el]["color"]
    x0, y0, x1, y1 = mm(0), mm(96 + oy), mm(84.5), mm(120 + oy)
    box = Image.new("RGBA", (x1 - x0, y1 - y0), (0, 0, 0, 0))
    bd = ImageDraw.Draw(box)
    fade = mm(6)
    for y in range(box.height):
        bd.line([(0, y), (box.width, y)], fill=(18, 16, 20, 215 if y > fade else round(120 + 95 * y / fade)))
    img.alpha_composite(box, (x0, y0))
    d = ImageDraw.Draw(img)
    d.text((mm(6), mm(103 + oy)), ELEMENT[el]["name"], font=F_NAME, fill=col, anchor="lm")
    d.text((mm(6), mm(111 + oy)), "(flavour text)", font=F_SUB, fill=(150, 140, 130), anchor="lm")

def plain_board(el):
    img = base(el)
    add_badge(img, el)
    add_name_box(img, el)
    return img

def extend(img, top_mm, bottom_mm, color=PANEL):
    """Grow the board with plain dark bands (top/bottom)."""
    W, H = img.size
    out = Image.new("RGBA", (W, H + mm(top_mm) + mm(bottom_mm)), color + (255,))
    out.alpha_composite(img, (0, mm(top_mm)))
    d = ImageDraw.Draw(out)
    if top_mm:
        d.line([(0, mm(top_mm)), (W, mm(top_mm))], fill=FRAME, width=mm(0.3))
    if bottom_mm:
        d.line([(0, mm(top_mm) + H), (W, mm(top_mm) + H)], fill=FRAME, width=mm(0.3))
    return out

# ------------------------------------------------------------------ seats & tokens
class Seat:
    def __init__(self, x, y, token, n, content=(0, 0), orient="col", zorder=0):
        self.x, self.y, self.token, self.n = x, y, token, n
        self.content, self.orient, self.zorder = content, orient, zorder

def draw_seat(img, s, col):
    d = ImageDraw.Draw(img)
    cx, cy, r = mm(s.x), mm(s.y), mm(SEAT_R)
    what = ICONS[s.token].get(s.n)
    fill = tint(col, 0.30) if what else SEAT_BG
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill + (240,), outline=col if what else FRAME, width=mm(0.4))
    ccx, ccy = cx + mm(s.content[0]), cy + mm(s.content[1])
    if what:
        if s.orient == "col":
            d.text((ccx, ccy - mm(2.6)), str(s.n), font=F_NUM, fill=GOLD, anchor="mm")
            paste_center(img, reward(what, mm(5.2)), ccx, ccy + mm(2.4))
        else:
            d.text((ccx - mm(3.4), ccy), str(s.n), font=F_NUM, fill=GOLD, anchor="mm")
            paste_center(img, reward(what, mm(5.2)), ccx + mm(3.0), ccy)
    else:
        d.text((ccx, ccy), str(s.n), font=F_NUM, fill=GOLD, anchor="mm")

def token_img(token):
    """Physical token: round cardboard piece with a visible edge (mountain/fog: shaped piece)."""
    D = mm(TOKEN_D)
    pad = mm(3)
    im = Image.new("RGBA", (D + pad * 2, D + pad * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    c = pad + D // 2
    if token in ("fire", "lake", "forest"):
        d.ellipse([c - D // 2, c - D // 2 + mm(0.7), c + D // 2, c + D // 2 + mm(0.7)], fill=(40, 30, 25, 255))
        art = icon(token, D)
        paste_center(im, art, c, c)
    else:  # mountain / fog: shaped pieces
        art = icon(token, round(D * 0.95))
        edge = Image.new("RGBA", art.size, (40, 30, 25, 255))
        edge.putalpha(art.getchannel("A"))
        paste_center(im, edge, c, c + mm(0.7))
        paste_center(im, art, c, c)
    return im

def draw_token(scene, x, y, token):
    t = token_img(token)
    sh = Image.new("RGBA", t.size, (0, 0, 0, 0))
    sh.putalpha(t.getchannel("A").point(lambda a: a * 0.55))
    sh = sh.filter(ImageFilter.GaussianBlur(mm(0.9)))
    paste_center(scene, sh, mm(x + 0.9), mm(y + 1.2))
    paste_center(scene, t, mm(x), mm(y))

def table(w_mm, h_mm, seed=3):
    W, H = mm(w_mm), mm(h_mm)
    small = Image.new("RGB", (max(1, W // 8), max(1, H // 8)), (150, 110, 72))
    px = small.load()
    rnd = random.Random(seed)
    for yy in range(small.height):
        band = math.sin(yy * 0.21) * 9 + math.sin(yy * 0.047) * 14
        for xx in range(small.width):
            v = band + rnd.uniform(-5, 5)
            px[xx, yy] = (round(150 + v), round(110 + v * 0.8), round(72 + v * 0.6))
    return small.resize((W, H), Image.BILINEAR).filter(ImageFilter.GaussianBlur(3)).convert("RGBA")

# ------------------------------------------------------------------ scene builder
def render(board_img, seats, el, tokens_on_top_first=True, extra=(0, 0, 0, 0), title=None):
    """board_img: full board (with extensions). seats: list of Seat in board-image mm.
    extra: table margin needed beyond the board (left, top, right, bottom) in mm."""
    col = ELEMENT[el]["color"]
    for s in sorted(seats, key=lambda s: s.zorder):
        draw_seat(board_img, s, col)
    bw, bh = board_img.width * 25.4 / DPI, board_img.height * 25.4 / DPI
    m = 12
    l, t, r, b = (m + e for e in extra)
    scene = table(bw + l + r, bh + t + b)
    # board shadow (follows the board outline, so die-cut notches cast proper shadows) + board
    sh = Image.new("RGBA", board_img.size, (0, 0, 0, 0))
    sh.putalpha(board_img.getchannel("A").point(lambda a: a * 150 // 255))
    sh = sh.filter(ImageFilter.GaussianBlur(mm(1.5)))
    scene.alpha_composite(sh, (mm(l + 1.2), mm(t + 1.8)))
    scene.alpha_composite(board_img, (mm(l), mm(t)))
    # tokens still in supply
    supply = [s for s in seats if s.n > PLACED[s.token]]
    supply.sort(key=lambda s: -s.zorder)          # lower zorder ends up on top
    for s in supply:
        draw_token(scene, s.x + l, s.y + t, s.token)
        if s.token == "lake" and s.n == 5:        # second Fog rides on the last Lake
            draw_token(scene, s.x + l, s.y + t, "fog")
    return scene

def sheet(scenes, title, subtitle, path):
    gap, head = mm(8), mm(33)
    if "   " in subtitle:
        subtitle, second = subtitle.split("   ", 1)
    else:
        second = ""
    W = max(s.width for s in scenes)
    H = head + sum(s.height for s in scenes) + gap * (len(scenes) - 1)
    out = Image.new("RGB", (W, H), (16, 15, 18))
    d = ImageDraw.Draw(out)
    d.text((mm(8), mm(10)), title, font=F_TITLE, fill=(240, 235, 225), anchor="lm")
    d.text((mm(8), mm(19)), subtitle, font=F_SUB, fill=(170, 165, 155), anchor="lm")
    d.text((mm(8), mm(25.5)), second, font=F_SUB, fill=(130, 125, 118), anchor="lm")
    y = head
    for s in scenes:
        out.paste(s.convert("RGB"), ((W - s.width) // 2, y)); y += s.height + gap
    out = out.resize((round(W * PREVIEW_SCALE), round(H * PREVIEW_SCALE)), Image.LANCZOS)
    out.save(path, dpi=(DPI * PREVIEW_SCALE,) * 2)
    print("wrote", path.name)

def rows_for(el, rows):
    """Split an element's tracks over `rows` rows. Fire is split evenly; Earth/Water one track per row."""
    tr = TRACKS[el]
    if el == "fire":
        per = 12 // rows
        return [[("fire", n) for n in range(1 + i * per, 1 + (i + 1) * per)] for i in range(rows)]
    out = [[(tok, n) for n in range(1, cnt + 1)] for tok, cnt in tr]
    return out + [[] for _ in range(rows - len(out))]

# ================================================================== concepts
def c1_art_columns(el):
    """Shingled columns over the character art (board stays 120 x 205)."""
    img = base(el); add_badge(img, el)
    pitch, xs = 17.0, [16.5, 46.5]
    seats = []
    for ci, col in enumerate(rows_for(el, 2)):
        for i, (tok, n) in enumerate(col):
            # content in the top band that stays uncovered once the token above is gone
            seats.append(Seat(xs[ci], 16.5 + i * pitch, tok, n, content=(0, -(SEAT_R - pitch / 2)),
                              orient="row", zorder=n))
    return render(img, seats, el)

def c2_edge_bites(el):
    """Tokens overhang the top and bottom edges; only a 9 mm cap of each seat is printed."""
    depth = 9.0
    two = bool(rows_for(el, 2)[1])
    img = extend(plain_board(el), depth, depth if two else 0)
    H = BOARD[1] + depth * (2 if two else 1)
    seats = []
    for ri, row in enumerate(rows_for(el, 2)):
        for i, (tok, n) in enumerate(row):
            x = 17.5 + i * 34
            if ri == 0:
                seats.append(Seat(x, depth - SEAT_R, tok, n, content=(0, SEAT_R - depth / 2), orient="row"))
            else:
                seats.append(Seat(x, H - depth + SEAT_R, tok, n, content=(0, -(SEAT_R - depth / 2)), orient="row"))
    return render(img, seats, el, extra=(0, SEAT_R, 0, SEAT_R))

def c3_rails(el):
    """Full seats on rails above and below the board (the 6 + 6 idea from the PSD)."""
    rail = 32.0
    two = bool(rows_for(el, 2)[1])
    img = extend(plain_board(el), rail, rail if two else 0)
    H = BOARD[1] + rail * (2 if two else 1)
    seats = []
    for ri, row in enumerate(rows_for(el, 2)):
        for i, (tok, n) in enumerate(row):
            seats.append(Seat(17.5 + i * 34, rail / 2 if ri == 0 else H - rail / 2, tok, n))
    return render(img, seats, el)

def c4_shingled_rail(el):
    """One rail under the board; tokens overlap like fanned coins, all 12 Fire in one row."""
    rail = 33.0
    img = extend(plain_board(el), 0, rail)
    y = BOARD[1] + rail / 2
    pitch, x = 15.5, 4 + SEAT_R
    seats = []
    for tok, cnt in TRACKS[el]:
        for n in range(1, cnt + 1):
            seats.append(Seat(x, y, tok, n, content=(-(SEAT_R - pitch / 2), 0), zorder=n))
            x += pitch
        x += TOKEN_D - pitch + 8
    return render(img, seats, el)

def c5_table_row(el):
    """Board unchanged except a 5 mm number strip on the top edge; tokens lie on the table."""
    strip = 5.0
    img = extend(plain_board(el), strip, 0)
    d = ImageDraw.Draw(img)
    col = ELEMENT[el]["color"]
    pitch = 16.5
    seats_pos, x = [], 4 + TOKEN_R
    for tok, cnt in TRACKS[el]:
        for n in range(1, cnt + 1):
            seats_pos.append((x, tok, n)); x += pitch
        x += TOKEN_D - pitch + 8
    # strip labels (always visible)
    for x, tok, n in seats_pos:
        what = ICONS[tok].get(n)
        lx = x - (TOKEN_R - pitch / 2)
        if what:
            d.rounded_rectangle([mm(lx - 7), mm(0.6), mm(lx + 7), mm(strip - 0.6)], radius=mm(1.2),
                                fill=tint(col, 0.35, PANEL), outline=col, width=mm(0.25))
            d.text((mm(lx - 2.6), mm(strip / 2)), str(n), font=F_NUM, fill=GOLD, anchor="mm")
            paste_center(img, reward(what, mm(3.6)), mm(lx + 3), mm(strip / 2))
        else:
            d.text((mm(lx), mm(strip / 2)), str(n), font=F_NUM, fill=GOLD, anchor="mm")
    # tokens on the table, fanned, just above the board
    l = t = 12
    extra_top = TOKEN_D + 3
    bw, bh = img.width * 25.4 / DPI, img.height * 25.4 / DPI
    scene = table(bw + 2 * l, bh + t + extra_top + 12)
    sh = Image.new("RGBA", img.size, (0, 0, 0, 150)).filter(ImageFilter.GaussianBlur(mm(1.5)))
    by = t + extra_top
    scene.alpha_composite(sh, (mm(l + 1.2), mm(by + 1.8)))
    scene.alpha_composite(img, (mm(l), mm(by)))
    supply = [(x, tok, n) for x, tok, n in seats_pos if n > PLACED[tok]]
    for x, tok, n in sorted(supply, key=lambda s: -s[2]):
        draw_token(scene, x + l, by - TOKEN_R - 1.5, tok)
        if tok == "lake" and n == 5:
            draw_token(scene, x + l, by - TOKEN_R - 1.5, "fog")
    return scene

def _cut_layout(el, band, notch_r, center_in):
    """Shared by F and G: one row of notches on the top edge, a second on the bottom
    edge if the element needs it. center_in = how far the notch centre sits inside the edge."""
    rows = [r for r in rows_for(el, 2) if r] if el != "water" else [rows_for(el, 2)[0]]
    top, bottom = band, (band if len(rows) > 1 else 0)
    img = extend(plain_board(el), top, bottom)
    H = img.height * 25.4 / DPI
    spots = []
    for ri, row in enumerate(rows):
        for i, (tok, n) in enumerate(row):
            x = 17.5 + i * 34
            spots.append((x, center_in if ri == 0 else H - center_in, ri, tok, n))
    return img, spots, H

def c6_notches(el):
    """Your sketch: half-circle notches die-cut into the board edge. Tokens lie on the
    table inside the notch; the label under each notch is always visible."""
    nr = TOKEN_R + 1.0
    img, spots, H = _cut_layout(el, nr + 7.0, nr, 0.0)
    alpha = img.getchannel("A")
    ad = ImageDraw.Draw(alpha)
    d = ImageDraw.Draw(img)
    col = ELEMENT[el]["color"]
    for x, y, ri, tok, n in spots:
        r = mm(nr)
        ad.ellipse([mm(x) - r, mm(y) - r, mm(x) + r, mm(y) + r], fill=0)
        # cut edge (board thickness)
        d.ellipse([mm(x) - r - mm(0.5), mm(y) - r - mm(0.5), mm(x) + r + mm(0.5), mm(y) + r + mm(0.5)],
                  outline=(10, 9, 11), width=mm(0.8))
        ly = nr + 3.5 if ri == 0 else H - nr - 3.5
        what = ICONS[tok].get(n)
        if what:
            d.rounded_rectangle([mm(x - 7.5), mm(ly - 2.8), mm(x + 7.5), mm(ly + 2.8)], radius=mm(1.3),
                                fill=tint(col, 0.35, PANEL), outline=col, width=mm(0.25))
            d.text((mm(x - 3), mm(ly)), str(n), font=F_NUM, fill=GOLD, anchor="mm")
            paste_center(img, reward(what, mm(4)), mm(x + 3.2), mm(ly))
        else:
            d.text((mm(x), mm(ly)), str(n), font=F_NUM, fill=GOLD, anchor="mm")
    img.putalpha(alpha)
    return _render_spots(img, spots, el)

def _render_spots(img, spots, el, well=False):
    bw, bh = img.width * 25.4 / DPI, img.height * 25.4 / DPI
    m = 12
    ext = 0 if well else TOKEN_R + 2
    l, t = m, m + ext
    scene = table(bw + 2 * m, bh + 2 * m + 2 * ext)
    sh = Image.new("RGBA", img.size, (0, 0, 0, 0))
    sh.putalpha(img.getchannel("A").point(lambda a: a * 150 // 255))
    scene.alpha_composite(sh.filter(ImageFilter.GaussianBlur(mm(1.5))), (mm(l + 1.2), mm(t + 1.8)))
    scene.alpha_composite(img, (mm(l), mm(t)))
    for x, y, ri, tok, n in spots:
        if n > PLACED[tok]:
            draw_token(scene, x + l, y + t, tok)
            if tok == "lake" and n == 5:
                draw_token(scene, x + l, y + t, "fog")
    return scene

def c7_wells(el):
    """Two-layer board: the top layer has U-shaped wells open to the edge, the bottom
    layer shows through with the number + icon. The token sits fully in the well and
    covers its icon; slide it out over the open edge."""
    wr = TOKEN_R + 0.8
    band = 2 * wr + 2.5
    img, spots, H = _cut_layout(el, band, wr, wr + 1.0)
    d = ImageDraw.Draw(img)
    col = ELEMENT[el]["color"]
    floor = tint(col, 0.18, (14, 13, 16))
    for x, y, ri, tok, n in spots:
        r = mm(wr)
        cx, cy = mm(x), mm(y)
        # well = circle + channel to the edge (slightly narrower than the circle)
        ch = mm(wr * 0.78)
        edge_y = 0 if ri == 0 else img.height
        shape = Image.new("L", img.size, 0)
        sd = ImageDraw.Draw(shape)
        sd.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
        sd.rectangle([cx - ch, min(cy, edge_y), cx + ch, max(cy, edge_y)], fill=255)
        fl = Image.new("RGBA", img.size, floor + (255,))
        img.paste(fl, (0, 0), shape)
        # inner shadow along the well wall (top layer is ~1.5 mm thick)
        wall = shape.filter(ImageFilter.GaussianBlur(mm(0.9)))
        inner = Image.eval(wall, lambda v: max(0, 255 - v))
        inner = Image.composite(inner, Image.new("L", img.size, 0), shape)
        img.alpha_composite(Image.merge("RGBA", (*[Image.new("L", img.size, 0)] * 3, inner.point(lambda v: min(255, v * 2)))))
        what = ICONS[tok].get(n)
        if what:
            d.ellipse([cx - mm(9), cy - mm(9), cx + mm(9), cy + mm(9)], outline=col, width=mm(0.35))
            d.text((cx, cy - mm(3)), str(n), font=F_NUM, fill=GOLD, anchor="mm")
            paste_center(img, reward(what, mm(6)), cx, cy + mm(2.8))
        else:
            d.text((cx, cy), str(n), font=F_NUM, fill=GOLD, anchor="mm")
    return _render_spots(img, spots, el, well=True)

CONCEPTS = [
    ("A", "art-columns", c1_art_columns, "A · Shingled columns over the art",
     "Board stays 120 × 205. Two overlapping columns of seats cover the art; the badge stays in place."),
    ("B", "edge-bites", c2_edge_bites, "B · Edge bites",
     "Tokens hang half off the top and bottom edges. The board grows by 9 mm at each edge (138 mm tall)."),
    ("C", "rails", c3_rails, "C · Rails, 6 + 6",
     "Full seats on 32 mm rails above and below the board (184 mm tall), attached or as separate strips."),
    ("D", "shingled-rail", c4_shingled_rail, "D · One fanned rail",
     "All seats in one overlapping row on a 33 mm rail under the board (153 mm tall)."),
    ("E", "table-row", c5_table_row, "E · Table row + edge numbers",
     "Board grows by only 5 mm. Tokens lie fanned on the table, and a strip on the board edge numbers them."),
    ("F", "notches", c6_notches, "F · Die-cut notches",
     "Your sketch. Half-circle notches cut into the board edge; tokens lie on the table inside them. +22 mm per notched edge."),
    ("G", "wells", c7_wells, "G · Two-layer wells",
     "The top layer has U-wells open to the edge, and the printed bottom layer shows through. Each token covers its icon. +33 mm per edge."),
]

def main():
    for old in OUT.glob("concept-*.png"):
        old.unlink()
    for cid, slug, fn, title, sub in CONCEPTS:
        scenes = [fn(el) for el in ("earth", "water", "fire")]
        state = "Mid-game: Forest 2, Mountain 2, Lake 3, Fire 8 on the main board."
        sheet(scenes, title, sub + "   " + state, OUT / f"concept-{cid}_{slug}.png")

if __name__ == "__main__":
    main()
