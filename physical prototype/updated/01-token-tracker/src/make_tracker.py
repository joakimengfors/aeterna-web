"""Token tracker for the 120 x 205 mm player boards.

Run:  python make_tracker.py         (from this folder)
Output goes to ../out/

Design: a marker track inside the dark text box at the bottom-left of the board
(where the placeholder flavour text was). One small marker (8 mm cube/disc) per
track shows how many of that token type are on the main board.

All sizes are mm, rendered at 300 dpi. Board coordinates: (0,0) = top-left of the
120 x 205 mm board (= PSD canvas y 288 px).

base_<element>.png are renders of Elemental_cards_120x205.psd with the flavour
text box, the name text and the SPECIAL badge hidden (made with psd-tools).
"""
import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = Path(__file__).parent
OUT = HERE.parent / "out"
OUT.mkdir(exist_ok=True)

DPI = 300
def mm(v): return round(v * DPI / 25.4)

BOARD_MM = (205.0, 120.0)
PSD_CANVAS_PX = (2421, 2025)
PSD_BOARD_TOP_PX = 288

# ---------------------------------------------------------------- layout knobs
PANEL = (0.0, 78.8, 84.5, 120.0)       # x0, y0, x1, y1 – same box as the old flavour text
NAME_POS = (6.0, 85.0)                 # left / vertical centre of the name
NAME_SIZE = 5.6
# SPECIAL badge: vertically centred on the ability row (PSD skill boxes y 635..1017 px),
# just left of the first ability box (x 1009 px). Original size 191 px = 16.2 mm.
BADGE_CENTER = (76.6, 45.55)
BADGE_MM = 16.2
TRACK_X = 5.0                          # left edge of the first track icon
ROW_Y = (97.0, 110.0)                  # vertical centre of track rows 1 and 2
SPACE_MM = 10.0                        # track space (fits an 8 mm marker cube)
PITCH_MM = 11.4
ICON_COL_MM = 11.5                     # room for the token icon at the start of a row

GOLD = (242, 196, 90)
FRAME = (120, 104, 72)
SPACE_BG = (26, 24, 28)

ELEMENT = {
    "earth": dict(name="Kaijom",   color=(141, 198, 63)),
    "water": dict(name="Nitsuji",  color=(80, 190, 245)),
    "fire":  dict(name="Krakatoa", color=(255, 140, 40)),
}

# Track content. Numbers = tokens of that type on the main board.
#   icons: number -> "move" (footprints) | "win" (trophy) | "fog"
#   zone:  numbers that get the element-coloured highlight
TRACKS = {
    "earth": [
        dict(token="forest",   rows=[[1, 2, 3]],    icons={1: "move", 2: "move", 3: "win"}, zone={1, 2, 3}),
        dict(token="mountain", rows=[[1, 2, 3, 4]], icons={1: "move", 2: "move", 3: "move", 4: "move"}, zone={1, 2, 3, 4}),
    ],
    "water": [
        dict(token="lake", rows=[[1, 2, 3, 4, 5]], icons={5: "fog"}, zone={5}),
    ],
    "fire": [
        # 11 Fire tokens: +1 movement while 4 or fewer in supply (7+ on the board), win at 11
        dict(token="fire", rows=[[1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11]],
             icons={7: "move", 8: "move", 9: "move", 10: "move", 11: "win"},
             zone={7, 8, 9, 10, 11}),
    ],
}

FONTS = HERE / "fonts"
F_NAME = ImageFont.truetype(str(FONTS / "Montserrat-Bold.ttf"), mm(NAME_SIZE))
F_NUM = ImageFont.truetype(str(FONTS / "Montserrat-Bold.ttf"), mm(3.3))

def icon(name, size_px):
    files = {"move": "move.png", "fog": "fog_hi.png", "lake": "lake_hi.png",
             "fire": "fire_hi.png", "forest": "forest_hi.png", "mountain": "mountain_hi.png"}
    im = Image.open(HERE / "icons" / files[name]).convert("RGBA")
    im = im.crop(im.getbbox())
    s = size_px / max(im.size)
    return im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)

def trophy(size_px):
    S = size_px * 4
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    g, dk = (247, 190, 40), (205, 140, 20)
    w = S
    d.ellipse([w*0.08, w*0.12, w*0.40, w*0.46], outline=dk, width=round(w*0.06))
    d.ellipse([w*0.60, w*0.12, w*0.92, w*0.46], outline=dk, width=round(w*0.06))
    d.pieslice([w*0.22, -w*0.30, w*0.78, w*0.62], 0, 180, fill=g)
    d.rectangle([w*0.22, w*0.06, w*0.78, w*0.17], fill=g)
    d.rectangle([w*0.45, w*0.58, w*0.55, w*0.76], fill=dk)
    d.rounded_rectangle([w*0.28, w*0.76, w*0.72, w*0.92], radius=w*0.03, fill=g)
    cx, cy, R, r = w*0.5, w*0.28, w*0.11, w*0.045
    pts = [(cx + (R if i % 2 == 0 else r) * math.cos(-math.pi/2 + i*math.pi/5),
            cy + (R if i % 2 == 0 else r) * math.sin(-math.pi/2 + i*math.pi/5)) for i in range(10)]
    d.polygon(pts, fill=(255, 250, 230))
    return im.resize((size_px, size_px), Image.LANCZOS)

def paste_center(dst, im, cx, cy):
    dst.alpha_composite(im, (round(cx - im.width/2), round(cy - im.height/2)))

def tint(c, k):  # mix colour towards the dark background
    return tuple(round(SPACE_BG[i] + (c[i] - SPACE_BG[i]) * k) for i in range(3))

def draw_overlay(name):
    """Transparent layer the size of the 120 x 205 board."""
    W, H = mm(BOARD_MM[0]), mm(BOARD_MM[1])
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    col = ELEMENT[name]["color"]
    x0, y0, x1, y1 = (mm(v) for v in PANEL)

    # panel: dark, slightly see-through at the top so the art fades into it
    panel = Image.new("RGBA", (x1 - x0, y1 - y0), (0, 0, 0, 0))
    pd = ImageDraw.Draw(panel)
    fade = mm(6)
    for y in range(panel.height):
        a = 215 if y > fade else round(120 + 95 * y / fade)
        pd.line([(0, y), (panel.width, y)], fill=(18, 16, 20, a))
    ov.alpha_composite(panel, (x0, y0))
    d = ImageDraw.Draw(ov)
    d.line([(x0, y0), (x1, y0)], fill=col + (200,), width=mm(0.35))

    # name
    d.text((mm(NAME_POS[0]), mm(NAME_POS[1])), ELEMENT[name]["name"], font=F_NAME, fill=col, anchor="lm")

    # tracks
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    rows = []
    for t in TRACKS[name]:
        for ri, r in enumerate(t["rows"]):
            rows.append((t, ri, r))
    if len(rows) == 1:
        row_ys = [(ROW_Y[0] + ROW_Y[1]) / 2]
    else:
        row_ys = ROW_Y
    s2 = mm(SPACE_MM / 2)
    items = []
    for (t, ri, nums), cy_mm in zip(rows, row_ys):
        cy = mm(cy_mm)
        if ri == 0:
            paste_center(ov, icon(t["token"], mm(8.5)), mm(TRACK_X + 4.25), cy)
        for i, n in enumerate(nums):
            cx = mm(TRACK_X + ICON_COL_MM + SPACE_MM / 2 + i * PITCH_MM)
            items.append((t, n, cx, cy))
            if n in t["zone"]:
                gd.rounded_rectangle([cx - s2 - mm(0.6), cy - s2 - mm(0.6), cx + s2 + mm(0.6), cy + s2 + mm(0.6)],
                                     radius=mm(2.2), fill=col + (110,))
    ov.alpha_composite(glow.filter(ImageFilter.GaussianBlur(mm(0.7))))
    for t, n, cx, cy in items:
        z = n in t["zone"]
        d.rounded_rectangle([cx - s2, cy - s2, cx + s2, cy + s2], radius=mm(1.8),
                            fill=tint(col, 0.28) if z else SPACE_BG,
                            outline=col if z else FRAME, width=mm(0.3))
        what = t["icons"].get(n)
        if what:
            d.text((cx, cy - mm(2.2)), str(n), font=F_NUM, fill=GOLD, anchor="mm")
            ic = trophy(mm(4.6)) if what == "win" else icon(what, mm(4.4))
            paste_center(ov, ic, cx, cy + mm(2.1))
        else:
            d.text((cx, cy), str(n), font=F_NUM, fill=GOLD, anchor="mm")

    # SPECIAL badge, moved up
    badge = Image.open(HERE / f"special_badge_{name}.png").convert("RGBA")
    badge = badge.resize((mm(BADGE_MM), mm(BADGE_MM)), Image.LANCZOS)
    paste_center(ov, badge, mm(BADGE_CENTER[0]), mm(BADGE_CENTER[1]))
    return ov

def main():
    for old in OUT.glob("*.png"):
        old.unlink()
    previews = []
    for name in TRACKS:
        ov = draw_overlay(name)
        ov.save(OUT / f"tracker_{name}_board-overlay.png", dpi=(DPI, DPI))
        psd = Image.new("RGBA", PSD_CANVAS_PX, (0, 0, 0, 0))
        psd.alpha_composite(ov, (0, PSD_BOARD_TOP_PX))
        psd.save(OUT / f"tracker_{name}_psd-overlay.png", dpi=(DPI, DPI))
        base = HERE / f"base_{name}.png"
        if base.exists():
            b = Image.open(base).convert("RGBA")
            b.alpha_composite(ov)
            b = b.convert("RGB")
            b.save(OUT / f"preview_{name}.png", dpi=(DPI, DPI))
            previews.append(b)
    if previews:
        gap = mm(4)
        sheet = Image.new("RGB", (previews[0].width, sum(p.height for p in previews) + gap * (len(previews) - 1)), (12, 12, 12))
        y = 0
        for p in previews:
            sheet.paste(p, (0, y)); y += p.height + gap
        sheet.save(OUT / "preview_all.png", dpi=(DPI, DPI))
    print("written to", OUT)

if __name__ == "__main__":
    main()
