"""Re-render the groups that have wrong text, with that text hidden, and draw the right text."""
import sys, numpy as np
from psd_tools import PSDImage
from PIL import Image, ImageDraw, ImageFont
psd, cache, fonts, MINION = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
REG = ImageFont.truetype(f'{fonts}/Montserrat-Regular.ttf', 33)
GREEN = (139, 207, 41, 255); WHITE = (255, 255, 255, 255)
p = PSDImage.open(psd)
VP = (0, 0, p.width, p.height)
g8 = [l for l in p if l.name == 'Group 8'][0]
G = {l.name: l for l in g8}

def show(el):
    for n, l in G.items(): l.visible = (n == el)

def find(root, name):
    return [l for l in root.descendants() if l.name == name][0]

def ink_bands(img):
    a = np.asarray(img)[..., 3]
    ys = np.where((a > 40).any(axis=1))[0]
    bands, st = [], ys[0]
    for i in range(1, len(ys)):
        if ys[i] != ys[i - 1] + 1: bands.append((st, ys[i - 1])); st = ys[i]
    bands.append((st, ys[-1]))
    return bands

def rich_line(img, items, cx, baseline, font=REG, icon_cy=None, left=None):
    """items: list of (kind, value, colour); kind 't' text or 'i' icon image. Centred on cx."""
    d = ImageDraw.Draw(img)
    sp = font.getlength(' ')
    PAD = 7   # extra room either side of an icon
    ws = [font.getlength(v) if k == 't' else v.width + 2 * PAD for k, v, c in items]
    gaps = [0] + [0 if (k == 't' and v[:1] in ',.') else sp for k, v, c in items[1:]]   # no space before , or .
    total = sum(ws) + sum(gaps)
    x = cx - total / 2 if left is None else left
    capH = -font.getbbox('H', anchor='ls')[1]
    for (k, v, c), w, g in zip(items, ws, gaps):
        x += g
        if k == 't':
            d.text((x, baseline), v, font=font, fill=c, anchor='ls')
        else:
            cy = icon_cy if icon_cy is not None else baseline - capH / 2
            img.alpha_composite(v, (round(x + PAD), round(cy - v.height / 2)))
        x += w

# ---------------- Earth
show('earth')
earth = G['earth']
water_icon = find(earth, 'Group 2 copy').composite().convert('RGBA')      # Water elemental, 60 px
forest_icon = find(earth, 'forest copy 5').composite().convert('RGBA')
_m = Image.open(MINION).convert('RGBA'); _m = _m.crop(_m.getbbox())
minion_icon = _m.resize((round(_m.width * 52 / _m.height), 52), Image.LANCZOS)   # Stone Minion
for im in (water_icon, forest_icon, minion_icon): print('icon', im.size)

# Start of Turn: "Move [minion] one space"
start = [l for l in earth if l.name == 'start'][0]
g5 = find(start, 'Group 5'); g5.visible = False
img = start.composite(viewport=VP).convert('RGBA'); g5.visible = True
rich_line(img, [('t', 'Move', WHITE), ('i', minion_icon, None), ('t', 'one space', WHITE)],
          (1008 + 2377) / 2, 525, icon_cy=507)
img.save(f'{cache}/earth_start.png')

# Win Condition: "Catch [water] or have 3 [forest] in play at / the same time"
win = [l for l in earth if l.name == 'wincon'][0]
hide = [l for l in win if l.kind == 'type' and 'Can not' in (l.text or '')] + \
       [find(win, 'forest copy 5'), find(win, 'Group 2 copy')]
for l in hide: l.visible = False
img = win.composite(viewport=VP).convert('RGBA')
for l in hide: l.visible = True
cx = (1007 + 1685) / 2
mid = (1155 + 1349) / 2 + 4
lh = 54
rich_line(img, [('t', 'Catch', WHITE), ('i', water_icon, None), ('t', 'or', GREEN), ('t', 'have 3', WHITE),
                ('i', forest_icon, None), ('t', 'in play at', WHITE)], cx, mid - lh / 2 + 12)
rich_line(img, [('t', 'the same time', WHITE)], cx, mid + lh / 2 + 12)
img.save(f'{cache}/earth_wincon.png')

# Restrictions: drop the Fog -> "Can not move on [fire] or / end a move on [mountain]"
res = [l for l in earth if l.name == 'restriction'][0]
rt = [l for l in res if l.kind == 'type' and 'Can not' in (l.text or '')][0]
fire_l, fog_l, mtn_l = find(res, 'fire'), find(res, 'fog'), find(res, 'mountain')
fire_icon = fire_l.composite().convert('RGBA'); mtn_icon = mtn_l.composite().convert('RGBA')
tb = ink_bands(rt.composite(viewport=VP))
print('restriction bands', tb, 'ink left', rt.bbox)
x_left = rt.bbox[0]
capH = -REG.getbbox('H', anchor='ls')[1]
b1 = tb[0][0] + capH            # line 1 starts with a capital
b2 = tb[-1][0] + capH + 1       # line 2 starts with 'e' -> x-height top; use cap offset of line spacing instead
b2 = b1 + 46
for l in (rt, fire_l, fog_l, mtn_l): l.visible = False
img = res.composite(viewport=VP).convert('RGBA')
for l in (rt, fire_l, fog_l, mtn_l): l.visible = True
rich_line(img, [('t', 'Cannot move on', WHITE), ('i', fire_icon, None), ('t', 'or', WHITE)], 0, b1, left=x_left)
rich_line(img, [('t', 'end a move on', WHITE), ('i', mtn_icon, None)], 0, b2, left=x_left)
img.save(f'{cache}/earth_restriction.png')

def lines_at(img, lines, cx, first_base, lh, left=None, font=None):
    for i, items in enumerate(lines):
        if items: rich_line(img, items, cx, first_base + i * lh, font=font or REG, left=left)

T = lambda t, c=WHITE: ('t', t, c)
Ii = lambda im: ('i', im, None)
sk = [l for l in earth if l.name == 'skills'][0]
move_icon = find(sk, 'move').composite().convert('RGBA')
lake_icon = find(sk, 'water copy').composite().convert('RGBA')
forest_i = find(sk, 'forest copy').composite().convert('RGBA')

# Special Rule (same text as kaijom.png)
spg = [l for l in earth if l.name == 'special'][0]
g7 = find(spg, 'Group 7'); g7.visible = False
img = spg.composite(viewport=VP).convert('RGBA'); g7.visible = True
SP = ImageFont.truetype(REG.path, 35)
def sp_lines(img, lines, base, lh):
    lines_at(img, lines, 0, base, lh, left=1770, font=SP)
sp_lines(img, [[T('Ending a move on'), Ii(lake_icon), T('replaces')],
               [T('it with'), Ii(forest_i), T('on the same or an')],
               [T('adjacent hex.')],
               [],
               [Ii(minion_icon), T('destroys everything it')],
               [T('moves on. Restricts movement')],
               [T('like a'), Ii(mtn_icon)]], 1225, 47)
img.save(f'{cache}/earth_special.png')

# Abilities: hide every ability text, then draw them as on kaijom.png
titles = [l for l in sk.descendants() if l.kind == 'type' and l.parent.name.startswith('title')]
bodies = [l for g in sk if g.kind == 'group' and g.name.startswith('skil') for l in g if l.kind == 'group' and not l.name.startswith('title')]
for l in titles + bodies: l.visible = False
img = sk.composite(viewport=VP).convert('RGBA')
for l in titles + bodies: l.visible = True
CX = [1175, 1521, 1865, 2210]
LH = 46
# Uproot
lines_at(img, [[Ii(move_icon), T('3')], [], [T('+1'), Ii(move_icon), T('if you')], [T('have a'), Ii(forest_i)]], CX[0], 800, LH)
# Raise Mountain: two parts, divided like Fire's Flame Dash (order is up to you)
for n, l in G.items(): l.visible = (n == 'fire')
fsk = [l for l in G['fire'] if l.name == 'skills'][0]
line = find(fsk, 'Line 629').composite(viewport=VP).convert('RGBA')
for n, l in G.items(): l.visible = (n == 'earth')
img.alpha_composite(line)
lines_at(img, [[Ii(move_icon), T('1')]], CX[1], 795, LH)
lines_at(img, [[T('Place'), Ii(mtn_icon), T('on an')], [T('empty hex')]], CX[1], 905, LH)
# Landslide
lines_at(img, [[Ii(move_icon), T('= x'), Ii(mtn_icon)], [T('You may destroy')], [Ii(mtn_icon), T(', destroys'), Ii(forest_i)],
               [Ii(lake_icon), Ii(fire_icon), T('and'), Ii(mtn_icon)], [T('adjacent to it.')]], CX[2], 790, 44)
img.save(f'{cache}/earth_skills_common.png')     # Uproot, Raise Mountain, Landslide (4p adds Animate)
# Sprout (3p)
lines_at(img, [[T('Replace a'), Ii(lake_icon)], [T('next to a'), Ii(forest_i)], [T('with a'), Ii(forest_i)]], CX[3], 815, LH)
img.save(f'{cache}/earth_skills.png')

# Water: see fix_wf.py
print('done')
