"""Special Ability card fronts: art to the edge of the card and one dark text panel,
the same size and position on every card. 63 x 88 mm at 300 dpi = 744 x 1039 px. No bleed (prototype).
usage: make_cards.py <special_Card.psd> <Special_illustrations.psd> <fonts dir> <out dir>"""
import sys, io, numpy as np
from psd_tools import PSDImage
from PIL import Image, ImageDraw, ImageFont, ImageFilter
card_psd, ill_psd, fonts, out = sys.argv[1:5]
import os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'tools'))
from psdout import save_psd
os.makedirs(f'{out}/psd', exist_ok=True)
W, H = 744, 1039
FONT = ImageFont.truetype(f'{fonts}/Montserrat-Regular.ttf', 36)
GOLD = (233, 211, 139, 255)
# file name, illustration layer, text lines ([move] = footprints icon),
# point of the illustration (its own px) that goes to the card centre, zoom (1 = card width)
CARDS = [
    ('swap-places',           'Layer 6',  ['Swap places with another', 'elemental'], (375, 602), 1.0),
    ('move-2-ignore-terrain', 'Layer 11', ['[move] 2', 'ignore terrain'],            (375, 602), 1.0),
    ('move-3-in-a-line',      'Group 5',  ['[move] 3', 'in a line'],                 (375, 602), 1.0),
    ('teleport-to-shore',     'teleport', ['Teleport to an empty shore line'],       (375, 602), 1.0),
    ('use-any-ability',       'Group 4',  ['Use any of your other abilities'],       (350, 474), 1.08),  # rainbow top is at x 350, y 55
    ('use-start-of-turn',     'Layer 3',  ['Use your start of turn ability'],        (375, 560), 1.0),
]

p = PSDImage.open(card_psd)
tpl = [g for g in p if g.name == 'front copy 3'][0]
corners = [l for l in tpl if l.name == 'Layer 15'][0]
corners.visible = True
corners = corners.composite(viewport=(0, 0, p.width, p.height)).convert('RGBA').crop((1, 0, 1 + W, H))
mv = [l for l in tpl if l.name == 'move'][0]
move = PSDImage.open(io.BytesIO(mv.smart_object.data)).composite().convert('RGBA')
move = move.resize((round(move.width * 40 / move.height), 40), Image.LANCZOS)

def line_w(ln):
    return move.width + 12 + FONT.getlength(ln[6:].strip()) if ln.startswith('[move]') else FONT.getlength(ln)
# one panel for all cards: wide enough for the longest line, tall enough for two lines
lh, padx, pady = 46, 30, 20
capH = -FONT.getbbox('H', anchor='ls')[1]
pw = max(line_w(ln) for c in CARDS for ln in c[2]) + 2 * padx
ph = lh * 2 + 2 * pady - (lh - capH) + 14
pb = H - 70                                         # panel bottom
box = (round(W / 2 - pw / 2), round(pb - ph), round(W / 2 + pw / 2), pb)

q = PSDImage.open(ill_psd)
EXT = (-150, -30, 900, 1240)                       # render past the canvas: some art is wider
for name, layer, lines, (cx, cy), zoom in CARDS:
    for l in q: l.visible = (l.name == layer)
    lay = [l for l in q if l.name == layer][0]
    art = lay.composite(viewport=EXT).convert('RGBA')
    s = W / 750 * zoom
    art = art.resize((round(art.width * s), round(art.height * s)), Image.LANCZOS)
    left = round((cx - EXT[0]) * s - W / 2)
    top = round((cy - EXT[1]) * s - H / 2)
    card = Image.new('RGBA', (W, H), (31, 27, 31, 255))
    card.alpha_composite(art.crop((left, top, left + W, top + H)))
    layers = [('Art', card.copy())]
    a = np.asarray(card)[..., 3]
    assert a.min() == 255, f'{name}: art does not cover the card, change its point/zoom'
    widths = [line_w(ln) for ln in lines]
    sh = Image.new('RGBA', (W, H), (0, 0, 0, 0))     # soft shadow so the panel sits in the art
    ImageDraw.Draw(sh).rounded_rectangle(box, 16, fill=(0, 0, 0, 90))
    sh = sh.filter(ImageFilter.GaussianBlur(10))
    card.alpha_composite(sh)
    pan = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(pan).rounded_rectangle(box, 16, fill=(16, 14, 18, 190))
    card.alpha_composite(pan)
    layers += [('Panel shadow', sh), ('Text panel', pan)]
    txt = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(txt)
    first = (box[1] + box[3]) / 2 - lh * (len(lines) - 1) / 2 + capH / 2   # text centred in the panel
    for i, (ln, w) in enumerate(zip(lines, widths)):
        base = first + i * lh
        x = W / 2 - w / 2
        if ln.startswith('[move]'):
            txt.alpha_composite(move, (round(x), round(base - capH / 2 - move.height / 2)))
            d.text((x + move.width + 12, base), ln[6:].strip(), font=FONT, fill='white', anchor='ls')
        else:
            d.text((W / 2, base), ln, font=FONT, fill='white', anchor='ms')
    card.alpha_composite(txt); layers.append(('Text', txt))
    card.convert('RGB').save(f'{out}/special_{name}.png', dpi=(300, 300))
    save_psd(f'{out}/psd/special_{name}.psd', (W, H), layers)
    print(name)
