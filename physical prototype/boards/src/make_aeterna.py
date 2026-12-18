"""Aeterna (4-player island) board parts, in the same style as the PSD boards.
Frames come from Air's board (recoloured gold); art = elementals_illustration (aeterna).png;
text from public/assets/aeterna.png. Writes cache/aeterna_<part>.png (full PSD canvas)."""
import sys, numpy as np
from psd_tools import PSDImage
from PIL import Image, ImageDraw, ImageFont
psd, cache, fonts, ART, SPECIAL_ICON = sys.argv[1:6]
REG = ImageFont.truetype(f'{fonts}/Montserrat-Regular.ttf', 33)
BOLD33 = ImageFont.truetype(f'{fonts}/Montserrat-Bold.ttf', 33)
BOLD30 = ImageFont.truetype(f'{fonts}/Montserrat-Bold.ttf', 30)
NUM = ImageFont.truetype(f'{fonts}/Montserrat-Regular.ttf', 38)
GOLD = (216, 191, 76, 255); TITLE_GOLD = (230, 211, 141, 255); WHITE = (255, 255, 255, 255)
p = PSDImage.open(psd)
W, H = p.width, p.height
VP = (0, 0, W, H)
g8 = [l for l in p if l.name == 'Group 8'][0]
G = {l.name: l for l in g8}
def find(root, name): return [l for l in root.descendants() if l.name == name][0]
def child(root, name): return [l for l in root if l.name == name][0]
def show(el):
    for n, l in G.items(): l.visible = (n == el)

def gold(img, smin=22):
    """Recolour the element hue to Aeterna gold (keeps light and dark)."""
    a = np.asarray(img.convert('RGBA')).copy()
    hsv = np.asarray(Image.fromarray(a[..., :3]).convert('HSV')).copy()
    m = hsv[..., 1] > smin
    hsv[..., 0] = np.where(m, 34, hsv[..., 0])              # ~48 degrees
    rgb = np.asarray(Image.fromarray(hsv, 'HSV').convert('RGB'))
    a[..., :3] = rgb
    return Image.fromarray(a, 'RGBA')

def hidden(group, pred):
    """Render group with the descendants matching pred hidden."""
    hs = [l for l in group.descendants() if pred(l)]
    for l in hs: l.visible = False
    im = group.composite(viewport=VP).convert('RGBA')
    for l in hs: l.visible = True
    return im

# ---------------- icons
show('earth'); earth = G['earth']
ic = {'fire': find(earth, 'fire').composite().convert('RGBA'),
      'forest': find(earth, 'forest copy 5').composite().convert('RGBA'),
      'mountain': find(earth, 'mountain').composite().convert('RGBA'),
      'lake': find(earth, 'water copy').composite().convert('RGBA')}
sp = Image.open(SPECIAL_ICON).convert('RGBA'); sp = sp.crop(sp.getbbox())
ic['special'] = sp.resize((round(sp.width * 60 / sp.height), 60), Image.LANCZOS)
def big(name, h):
    im = ic[name]; return im.resize((round(im.width * h / im.height), h), Image.LANCZOS)
ic['fire_l'], ic['lake_l'], ic['forest_l'], ic['mountain_l'] = big('fire', 46), big('lake', 46), big('forest', 46), big('mountain', 38)

# ---------------- rich text
PAD = 6
def units(text):
    out = []
    for w in text.split(' '):
        if w.startswith('['):
            name, rest = w[1:].split(']')
            out.append(('i', name))
            if rest: out.append(('p', rest))
        elif w == '{or}': out.append(('o', 'or'))
        else: out.append(('t', w))
    return out
def wrap(text, font, width):
    spc = font.getlength(' ')
    lines, cur, cw = [], [], 0
    for k, v in units(text):
        w = ic[v].width + 2 * PAD if k == 'i' else font.getlength(v)
        glue = k == 'p'
        add = w + (0 if not cur or glue else spc)
        if cur and not glue and k != 'i' and cw + add > width:
            lines.append((cur, cw)); cur, cw = [], 0; add = w
        cur.append((k, v, w, glue)); cw += add
    lines.append((cur, cw))
    return lines
def draw_text(img, text, font, cx, cy, width, lh, fill=WHITE, align='c', x0=None):
    d = ImageDraw.Draw(img)
    spc = font.getlength(' ')
    capH = -font.getbbox('H', anchor='ls')[1]
    lines = wrap(text, font, width)
    top = cy - lh * len(lines) / 2
    for i, (line, cw) in enumerate(lines):
        base = top + i * lh + lh / 2 + capH / 2
        x = cx - cw / 2 if align == 'c' else x0
        for j, (k, v, w, glue) in enumerate(line):
            if j and not glue: x += spc
            if k == 'i':
                im = ic[v]; img.alpha_composite(im, (round(x + PAD), round(base - capH / 2 - im.height / 2)))
            else:
                d.text((x, base), v, font=font, fill=GOLD if k == 'o' else fill, anchor='ls')
            x += w
    return len(lines)

# ---------------- base: background + art + (gold) rock and name box
show('wind'); wind = G['wind']
bg = [l for l in p if l.kind == 'pixel'][0].composite(viewport=VP).convert('RGBA')
art_layer = [l for l in wind if l.kind == 'smartobject'][0]
keep = {'rock_BG', 'Rectangle 6 copy 2'}
hide = [l for l in wind if l.name not in keep]
for l in hide: l.visible = False
rock = wind.composite(viewport=VP).convert('RGBA')
for l in hide: l.visible = True
art = Image.open(ART).convert('RGBA')
s = (1705 - 288) / art.height
art = art.resize((round(art.width * s), 1705 - 288), Image.LANCZOS).crop((0, 0, 1260, 1705 - 288))
base = bg.copy()
base.alpha_composite(art, (0, 288))
base.alpha_composite(gold(rock, 40))
base.save(f'{cache}/aeterna_base.png')
print('base')

# ---------------- start
sb = gold(Image.open(f'{cache}/wind_startbox.png'))
sb.save(f'{cache}/aeterna_startbox.png')
st = sb.copy(); d = ImageDraw.Draw(st)
d.text(((1008 + 2377) / 2, 390), 'Start of Turn', font=BOLD33, fill=GOLD, anchor='mm')
draw_text(st, 'If the Elemental power is in balance, win the game.', REG, (1008 + 2377) / 2, 488, 1200, 46)
draw_text(st, 'If not, duplicate a token within 2 range.', REG, (1008 + 2377) / 2, 534, 1200, 46)
st.save(f'{cache}/aeterna_start.png')

# ---------------- abilities
sk = child(wind, 'skills')
img = gold(hidden(sk, lambda l: l.kind in ('type', 'smartobject')))
d = ImageDraw.Draw(img)
CX = [1173.5, 1519, 1864.5, 2207.5]
AB = [("Tide's Embrace", 'Place or move an ocean tile to an empty shore hex.'),
      ('Ash to Lush', 'Place [fire] on an empty hex.'),
      ('Bark and Bough', 'Place [forest] on an empty hex.'),
      ("Aeterna's Favor", "Remove an action marker from an Elemental's ability.")]
for cx, (title, text) in zip(CX, AB):
    d.text((cx, 689), title, font=BOLD30, fill=(228, 228, 228, 255), anchor='ms')
    draw_text(img, text, REG, cx, 868, 270, 46)
img.save(f'{cache}/aeterna_skills.png')
print('skills')

# ---------------- Win Condition: one tall box (Aeterna has no Restrictions)
win = child(wind, 'wincon')
wimg = gold(hidden(win, lambda l: (l.kind == 'type' and 'Win' not in l.name) or l.kind == 'smartobject'))
res = child(wind, 'restriction')
rimg = gold(hidden(res, lambda l: l.kind == 'type' or l.kind == 'smartobject'))
rimg.save(f'{cache}/aeterna_restriction.png')       # only used for its size
a = np.asarray(wimg)
top_, bot_ = 1030 - 2, 1349 + 3
grow = (1653 + 3) - bot_                             # down to the bottom of Restrictions
mid = 1300                                            # an empty row inside the box
tall = np.concatenate([a[:mid], np.repeat(a[mid:mid + 1], grow, 0), a[mid:]])[:H]
img = Image.fromarray(tall, 'RGBA')
draw_text(img, 'The [special] deck runs out {or} all Elemental power is equal at the start of your turn.',
          REG, (1007 + 1685) / 2, 1330, 560, 58)
img.save(f'{cache}/aeterna_wincon.png')
print('wincon')

# ---------------- Elemental Power (in the Special Rule box)
spg = child(wind, 'special')
img = gold(hidden(spg, lambda l: l.kind in ('type', 'smartobject') or (l.kind == 'group')))
d = ImageDraw.Draw(img)
d.text(((1700 + 2375) / 2, 1093), 'Elemental Power', font=BOLD33, fill=TITLE_GOLD, anchor='ms')
draw_text(img, "Move the markers along the track to show each Elemental's power.", REG, (1700 + 2375) / 2, 1210, 560, 46)
cell, gap, rowh = 78, 8, 90
x_cells = 1700 + 675 - 40 - (5 * cell + 4 * gap)
y0 = 1280
for r, icons in enumerate([['fire_l'], ['lake_l'], ['forest_l', 'mountain_l']]):
    y = y0 + r * rowh
    # icons, right-aligned before the cells
    ws = [ic[n].width for n in icons]
    plus = BOLD30.getlength('+') + 8 if len(icons) > 1 else 0
    x = x_cells - 22 - sum(ws) - plus
    for j, n in enumerate(icons):
        im = ic[n]; img.alpha_composite(im, (round(x), round(y + cell / 2 - im.height / 2)))
        x += im.width
        if j == 0 and len(icons) > 1:
            d.text((x + 4, y + cell / 2), '+', font=BOLD30, fill=WHITE, anchor='lm'); x += plus
    for c, label in enumerate(['1', '2', '3', '4', '5+']):
        cx0 = x_cells + c * (cell + gap)
        d.rounded_rectangle([cx0, y, cx0 + cell, y + cell], radius=6, fill=(18, 16, 18, 235), outline=(150, 135, 80, 255), width=2)
        d.text((cx0 + cell / 2, y + cell / 2 + 1), label, font=NUM, fill=WHITE, anchor='mm')
img.save(f'{cache}/aeterna_special.png')
print('special')
