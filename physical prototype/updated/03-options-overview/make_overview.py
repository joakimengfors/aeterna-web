"""One shareable overview of all tracker options, numbered 1-9. Every option fits the
fixed 205 x 120 mm player board.

Run:  python make_overview.py      (from this folder)
Output: Aeterna_tracker_options.pdf  (page 1 Fire, page 2 Earth, page 3 Water)
        page-1_fire.png, page-2_earth.png, page-3_water.png

The boards come from ../04-fit-120x205/src/make_fit.py (all drawn at the same scale).
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, JpegImagePlugin  # noqa: F401 (JPEG needed for PDF)

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "04-fit-120x205" / "src"))
import make_fit as mf  # noqa: E402

mc, mm = mf.mc, mf.mm
SCALE = 0.5                                   # 300 dpi renders -> 150 dpi pages

def font(weight, size_mm):
    return ImageFont.truetype(str(mc.ASSETS / f"fonts/Montserrat-{weight}.ttf"), round(mm(size_mm) * SCALE))

F_PAGE, F_PAGE_SUB = font("ExtraBold", 13), font("SemiBold", 6.2)
F_NUM, F_NAME, F_TAG, F_DESC = font("ExtraBold", 14), font("Bold", 8.5), font("SemiBold", 5.6), font("SemiBold", 5.6)
BG, INK, MUTED, ACCENT = (18, 17, 20), (240, 235, 225), (165, 160, 150), (242, 196, 90)

OPTIONS = {   # number -> (name, two description lines)
    1: ("Marker track", "Move a small marker (8 mm cube) along a numbered",
        "track in the art's text box."),
    2: ("Columns on the art", "Tokens rest in two overlapping columns on top of",
        "the character art."),
    3: ("Edge bites", "Tokens hang half off the top/bottom edge over a",
        "printed cap that shows the number and reward."),
    4: ("Seat grid, small tokens", "25 mm tokens in a grid on the art; the SPECIAL",
        "badge takes the 12th spot."),
    5: ("Fanned rail", "Tokens overlap like fanned coins in one row along",
        "the bottom of the board."),
    6: ("Table row", "Tokens lie on the table above the board; a thin",
        "strip along the board edge numbers them."),
    7: ("Die-cut notches", "Notches cut into the board edge hold the tokens;",
        "the label sits under each notch."),
    8: ("Two-layer wells", "Tokens sit in recessed wells on the art and cover",
        "the printed reward until you take them."),
    9: ("Deep edge bites", "Like 3, but half of each token lies on the board;",
        "a label under each seat stays visible when covered."),
}
PAGES = [
    ("fire", "Fire · Krakatoa", "11 Fire tokens (1 starts on the board): +1 movement from 7 on the board, win at 11. Shown with 7 placed."),
    ("earth", "Earth · Kaijom", "3 Forests (+1 movement each, win at 3) and 4 Mountains (+1 Firestorm move each). Shown with 2 + 2 placed."),
    ("water", "Water · Nitsuji", "5 Lakes; placing the last one also places the second Fog. Shown with 3 placed."),
]

def render_all():
    scenes = {}
    for num, slug, fn in mf.OPTIONS:
        for el, *_ in PAGES:
            sc = fn(el)
            scenes[(num, el)] = sc.resize((round(sc.width * SCALE), round(sc.height * SCALE)), Image.LANCZOS)
    return scenes

def page(el, title, subtitle, scenes):
    s = lambda v: round(mm(v) * SCALE)
    cols, gap, pad = 3, s(12), s(18)
    head_h, label_h = s(44), s(40)
    cw = max(sc.width for (n, e), sc in scenes.items() if e == el)
    ch = max(sc.height for (n, e), sc in scenes.items() if e == el)
    nums = sorted(OPTIONS)
    rows = [nums[i:i + cols] for i in range(0, len(nums), cols)]
    W = pad * 2 + cols * cw + (cols - 1) * gap
    H = pad + head_h + len(rows) * (label_h + ch) + (len(rows) - 1) * gap + s(22) + pad
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.text((pad, pad + s(8)), "Aeterna – which supply tracker do you prefer?", font=F_PAGE, fill=INK, anchor="lm")
    d.text((pad, pad + s(22)), f"{title}  ·  {subtitle}", font=F_PAGE_SUB, fill=MUTED, anchor="lm")
    d.text((pad, pad + s(31)), "Every option fits the same 205 × 120 mm player board. Tokens are 28 mm unless noted. All boards are drawn at the same scale.",
           font=F_PAGE_SUB, fill=MUTED, anchor="lm")
    y = pad + head_h
    for r in rows:
        x = pad
        for num in r:
            name, l1, l2 = OPTIONS[num]
            bx, by, br = x + s(9), y + s(9), s(9)
            d.ellipse([bx - br, by - br, bx + br, by + br], fill=ACCENT)
            d.text((bx, by + s(0.5)), str(num), font=F_NUM, fill=BG, anchor="mm")
            d.text((x + s(22), y + s(5)), name, font=F_NAME, fill=INK, anchor="lm")
            d.text((x + s(22), y + s(13)), mf.INFO[num][el], font=F_TAG, fill=ACCENT, anchor="lm")
            d.text((x, y + s(24)), l1, font=F_DESC, fill=MUTED, anchor="lm")
            d.text((x, y + s(31)), l2, font=F_DESC, fill=MUTED, anchor="lm")
            img.paste(scenes[(num, el)].convert("RGB"), (x, y + label_h))
            x += cw + gap
        y += label_h + ch + gap
    d.text((pad, H - pad - s(14)),
           "Options 2–9: your unplaced tokens sit on numbered seats and you take them in order. The seat you just emptied shows what is now active.",
           font=F_DESC, fill=MUTED, anchor="lm")
    d.text((pad, H - pad - s(6)),
           "Footprints = bonus movement · trophy = win · Fog = also place the second Fog.  “Rules tightened” = empty space inside the rule boxes removed; text keeps its size.",
           font=F_DESC, fill=MUTED, anchor="lm")
    return img

def main():
    scenes = render_all()
    pages = []
    for i, (el, title, sub) in enumerate(PAGES, 1):
        p = page(el, title, sub, scenes)
        p.save(HERE / f"page-{i}_{el}.png", dpi=(150, 150))
        pages.append(p)
        print("page", i, el, p.size)
    pages[0].save(HERE / "Aeterna_tracker_options.pdf", save_all=True, append_images=pages[1:], resolution=150)
    print("wrote Aeterna_tracker_options.pdf")

if __name__ == "__main__":
    main()
