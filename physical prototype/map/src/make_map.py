"""Main board, both sides, 400 x 400 mm at 300 dpi (4724 px). Prototype versions.
3-player side: turn-order circle Fire -> Earth -> Water (bottom right).
4-player side: turn-order circle Fire -> Earth -> Air/Aeterna -> Water, compass moved in a little
with six wind spaces (NE, E, SE, SW, W, NW).
usage: make_map.py <repo root> <out dir>"""
import sys, io, math, numpy as np
from PIL import Image, ImageDraw, ImageFilter
from psd_tools import PSDImage
root, out = sys.argv[1:3]
import os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tools'))
from psdout import save_psd
MM = 300 / 25.4
PX = lambda mm: round(mm * MM)
N = PX(400)
A = f'{root}/public/assets'

base = Image.open(f'{A}/board_big.png').convert('RGB').crop((872, 448, 872 + 1722, 448 + 1722))
base = base.resize((N, N), Image.LANCZOS).convert('RGBA')
k = N / 1722                                      # source px -> output px

def fig(path, h_mm, crop=True):
    im = Image.open(path).convert('RGBA')
    if crop: im = im.crop(im.getbbox())
    h = PX(h_mm); return im.resize((round(im.width * h / im.height), h), Image.LANCZOS)

def fit(im, box_mm):
    b = PX(box_mm); s = min(b / im.width, b / im.height)
    return im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)

FIG = 31                                           # figure box, mm
fire = fit(fig(f'{A}/meeples/fire-elemental.png', 60), FIG)
earth = fit(fig(f'{A}/meeples/earth-elemental.png', 60), FIG)
water = fit(fig(f'{A}/meeples/water-elemental.png', 60), FIG)
# Air: the two-figure icon from the player-board PSD (the only cut-out Air art so far)
p = PSDImage.open(f'{root}/physical prototype/Elemental_cards_120x205.psd')
so = [l for l in p.descendants() if l.name == 'wind copy'][0].smart_object
air = PSDImage.open(io.BytesIO(so.data)).composite().convert('RGBA')
air = fit(air.crop(air.getbbox()), FIG - 3)
# Aeterna: the gold emblem from the logo (dark background keyed out)
lg = np.asarray(Image.open(f'{A}/aeterna_logo.png').convert('RGB')).astype(float)
alpha = np.clip((lg.max(axis=2) - 45) * 3, 0, 255)
lg = np.dstack([lg, alpha]).astype(np.uint8)
emb = Image.fromarray(lg, 'RGBA').crop((0, 0, 1000, 560)); emb = emb.crop(emb.getbbox())
emb = fit(emb, 14)

def shadowed(dst, im, cx, cy, blur=14, alpha=170):
    x, y = round(cx - im.width / 2), round(cy - im.height / 2)
    sh = Image.new('RGBA', dst.size, (0, 0, 0, 0))
    a = im.split()[3].point(lambda v: v * alpha // 255)
    sh.paste(Image.new('RGBA', im.size, (0, 0, 0, 255)), (x + 6, y + 10), a)
    dst.alpha_composite(sh.filter(ImageFilter.GaussianBlur(blur)))
    dst.alpha_composite(im, (x, y))

def arrow(dst, cx, cy, ang, L=PX(11), W=PX(3.2), H=PX(6.4)):
    """White arrow centred on (cx, cy), pointing at angle ang (radians, screen coords)."""
    pts = [(-L / 2, -W / 2), (L / 2 - H * .8, -W / 2), (L / 2 - H * .8, -H / 2), (L / 2, 0),
           (L / 2 - H * .8, H / 2), (L / 2 - H * .8, W / 2), (-L / 2, W / 2)]
    c, s = math.cos(ang), math.sin(ang)
    P = [(cx + x * c - y * s, cy + x * s + y * c) for x, y in pts]
    sh = Image.new('RGBA', dst.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).polygon([(x + 5, y + 8) for x, y in P], fill=(0, 0, 0, 150))
    dst.alpha_composite(sh.filter(ImageFilter.GaussianBlur(10)))
    ImageDraw.Draw(dst).polygon(P, fill=(245, 243, 232, 255))

def backdrop(dst, cx, cy, r):
    g = Image.new('L', dst.size, 0)
    ImageDraw.Draw(g).ellipse((cx - r, cy - r, cx + r, cy + r), fill=150)
    g = g.filter(ImageFilter.GaussianBlur(r * .35))
    dst.alpha_composite(Image.merge('RGBA', [Image.new('L', dst.size, 8)] * 3 + [g]))

def turn_circle(img, figs, C=(345, 347), R=29):
    cx, cy = PX(C[0]), PX(C[1])
    backdrop(img, cx, cy, PX(R + 22))
    n = len(figs)
    for i in range(n):                                       # arrows between figures, clockwise
        a = math.radians(-90 + 360 / n * (i + .5))
        arrow(img, cx + PX(R + 2) * math.cos(a), cy + PX(R + 2) * math.sin(a), a + math.pi / 2)
    for i, f in enumerate(figs):
        a = math.radians(-90 + 360 / n * i)
        x, y = cx + PX(R) * math.cos(a), cy + PX(R) * math.sin(a)
        if isinstance(f, tuple):                             # Air with the Aeterna emblem
            shadowed(img, f[0], x - PX(2), y)
            shadowed(img, f[1], x + PX(11), y + PX(10), blur=8)
        else:
            shadowed(img, f, x, y)

# ---------------- 3-player side
side3 = base.copy()
tc = Image.new('RGBA', base.size, (0, 0, 0, 0))
turn_circle(tc, [fire, earth, water])
side3.alpha_composite(tc)
save_psd(f'{out}/map_3p_400x400mm.psd', (N, N), [('Map art', base), ('Turn order', tc)])
side3.convert('RGB').save(f'{out}/map_3p_400x400mm.png', dpi=(300, 300))
print('3p')

# ---------------- 4-player side
side4 = base.copy()
# move the compass in a little, so the wind spaces fit on the board
ccx, ccy, cr = 140 * k, 1595 * k, 124 * k
mask = Image.new('L', side4.size, 0)
ImageDraw.Draw(mask).ellipse((ccx - cr, ccy - cr, ccx + cr, ccy + cr), fill=255)
comp = side4.copy(); comp.putalpha(mask.filter(ImageFilter.GaussianBlur(6)))
comp = comp.crop((round(ccx - cr - 10), round(ccy - cr - 10), round(ccx + cr + 10), round(ccy + cr + 10)))
# cover the old compass with sea (inpainted at low resolution, then smoothed)
import cv2
rgb = np.asarray(side4.convert('RGB'))
f = 8
small = cv2.resize(rgb, (N // f, N // f), interpolation=cv2.INTER_AREA)
msmall = cv2.resize(np.asarray(mask), (N // f, N // f), interpolation=cv2.INTER_NEAREST)
msmall = cv2.dilate(msmall, np.ones((5, 5), np.uint8))
filled = cv2.inpaint(small, msmall, 12, cv2.INPAINT_TELEA)
filled = cv2.GaussianBlur(filled, (0, 0), 4)
filled = cv2.resize(filled, (N, N), interpolation=cv2.INTER_CUBIC).astype(float)
soft = np.asarray(mask.filter(ImageFilter.GaussianBlur(30))).astype(float)[..., None] / 255
soft = np.clip(soft * 1.6, 0, 1)
mix = rgb * (1 - soft) + filled * soft
side4 = Image.fromarray(mix.clip(0, 255).astype(np.uint8)).convert('RGBA')
NC = (PX(45), PX(357))                                         # new compass centre
art4 = side4.copy()
cl = Image.new('RGBA', base.size, (0, 0, 0, 0))
cl.alpha_composite(comp, (round(NC[0] - comp.width / 2), round(NC[1] - comp.height / 2)))
side4.alpha_composite(cl)
# six wind spaces at the hex directions
GOLD = (240, 196, 90, 255)
R, half = PX(31), PX(7.2)
ov = Image.new('RGBA', side4.size, (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
for ang in (-60, 0, 60, 120, 180, 240):
    t = math.radians(ang)
    x, y = NC[0] + R * math.cos(t), NC[1] + R * math.sin(t)
    pts = [(x + half * math.cos(math.radians(30 + 60 * j)), y + half * math.sin(math.radians(30 + 60 * j))) for j in range(6)]
    sh = Image.new('RGBA', side4.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).polygon([(px + 4, py + 7) for px, py in pts], fill=(0, 0, 0, 150))
    ov.alpha_composite(sh.filter(ImageFilter.GaussianBlur(10)))
    d.polygon(pts, fill=(18, 30, 44, 235), outline=GOLD, width=PX(.6))
side4.alpha_composite(ov)
tc = Image.new('RGBA', base.size, (0, 0, 0, 0))
turn_circle(tc, [fire, earth, (air, emb), water])
side4.alpha_composite(tc)
save_psd(f'{out}/map_4p_400x400mm.psd', (N, N), [('Map art (old compass removed)', art4), ('Compass (moved)', cl),
                                                 ('Wind spaces', ov), ('Turn order', tc)])
side4.convert('RGB').save(f'{out}/map_4p_400x400mm.png', dpi=(300, 300))
print('4p')
