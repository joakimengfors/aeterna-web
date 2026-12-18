"""Water and Fire texts, word for word as on the finished boards / the user's screenshots.
Runs after recolor_or.py (overwrites water_skills, fire_skills)."""
import sys
from psd_tools import PSDImage
from PIL import Image, ImageDraw, ImageFont
psd, cache, fonts = sys.argv[1:4]
REG = ImageFont.truetype(f'{fonts}/Montserrat-Regular.ttf', 33)
SP = ImageFont.truetype(f'{fonts}/Montserrat-Regular.ttf', 35)
WHITE = (255, 255, 255, 255); BLUE = (63, 217, 255, 255); ORANGE = (255, 114, 0, 255)
p = PSDImage.open(psd)
VP = (0, 0, p.width, p.height)
G = {l.name: l for l in [l for l in p if l.name == 'Group 8'][0]}
def show(el):
    for n, l in G.items(): l.visible = (n == el)
def part(el, name): return [l for l in G[el] if l.name == name][0]
def find(root, name): return [l for l in root.descendants() if l.name == name][0]
def icon(root, name): return find(root, name).composite().convert('RGBA')

def rich_line(img, items, cx, baseline, font=REG, left=None):
    d = ImageDraw.Draw(img)
    sp, PAD = font.getlength(' '), 7
    ws = [font.getlength(v) if k == 't' else v.width + 2 * PAD for k, v, c in items]
    gaps = [0] + [0 if (k == 't' and v[:1] in ',.') else sp for k, v, c in items[1:]]
    x = cx - (sum(ws) + sum(gaps)) / 2 if left is None else left
    capH = -font.getbbox('H', anchor='ls')[1]
    for (k, v, c), w, g in zip(items, ws, gaps):
        x += g
        if k == 't': d.text((x, baseline), v, font=font, fill=c, anchor='ls')
        else: img.alpha_composite(v, (round(x + PAD), round(baseline - capH / 2 - v.height / 2)))
        x += w
def lines_at(img, lines, cx, first, lh, font=REG, left=None):
    for i, items in enumerate(lines):
        if items: rich_line(img, items, cx, first + i * lh, font=font, left=left)
def centred(img, lines, cx, mid, lh=46, font=REG):
    capH = -font.getbbox('H', anchor='ls')[1]
    lines_at(img, lines, cx, mid - (len(lines) - 1) * lh / 2 + capH / 2, lh, font)
def without(layer, hide):
    for l in hide: l.visible = False
    img = layer.composite(viewport=VP).convert('RGBA')
    for l in hide: l.visible = True
    return img
T = lambda t, c=WHITE: ('t', t, c)
I = lambda im: ('i', im, None)
START_CX, START_BASE = (1008 + 2377) / 2, 525
CX = [1175, 1521, 1865, 2210]           # ability columns
SK_MID = 868                            # middle of the ability text area
RES_CX = (1006 + 1685) / 2

# ---------------------------------------------------------------- Water
show('water')
W = G['water']
move = icon(part('water', 'skills'), 'move')
lake = icon(W, 'water copy 7'); fog = icon(W, 'fog copy 7')
fire = icon(W, 'fire copy 22'); mtn = icon(W, 'mountain')
fire_el = icon(W, 'fire copy 14'); fire_el = fire_el.crop(fire_el.getbbox())
fire_el = fire_el.resize((round(fire_el.width * 72 / fire_el.height), 72), Image.LANCZOS)
water_el = icon(W, 'water element copy 3')

# Start of Turn: "[move] 1 or teleport to a [lake] or [fog]" (only the first "or" is a choice)
st = part('water', 'start')
img = without(st, [find(st, 'Group 5')])
rich_line(img, [I(move), T('1'), T('or', BLUE), T('teleport to a'), I(lake), T('or'), I(fog)], START_CX, START_BASE)
img.save(f'{cache}/water_start.png')

# Abilities (titles are drawn by layout.py)
sk = part('water', 'skills')
hide = [l for g in sk for l in g.descendants() if l.kind in ('type', 'smartobject')]
img = without(sk, hide)
centred(img, [[I(move), T('1')]], CX[0], SK_MID)
centred(img, [[T('Place 2'), I(lake), T('on')], [T('empty hexes')], [T('within 3 range')]], CX[1], SK_MID)
centred(img, [[T('Teleport from 1')], [T('shore hex to')], [T('another empty')], [T('shore hex')]], CX[2], SK_MID)
centred(img, [[I(water_el), T('and'), I(fog)], [T('switch places')]], CX[3], SK_MID, lh=52)
img.save(f'{cache}/water_skills.png')

# Restrictions
rs = part('water', 'restriction')
img = without(rs, [l for l in rs if l.kind in ('type', 'smartobject') and not l.name.startswith('Restrictions')])
rich_line(img, [T('Cannot move on'), I(mtn)], RES_CX, 1554)
img.save(f'{cache}/water_restriction.png')

# Special Rule
spg = part('water', 'special')
img = without(spg, [l for l in spg.descendants() if l.kind == 'smartobject'] + [find(spg, 'Group 6')])
lines_at(img, [[T('Replace'), I(fire), T('with'), I(lake), T('when')],
               [T('moving on it')],
               [T('When you place your last'), I(lake), T(',')],
               [T('place a'), I(fog), T('from your supply')],
               [T('on it')],
               [],
               [T('When you move,'), I(fog), T('moves')]], 0, 1225, 47, font=SP, left=1770)
img.save(f'{cache}/water_special.png')

# ---------------------------------------------------------------- Fire
show('fire')
F = G['fire']
forest = icon(F, 'forest')
fire = icon(F, 'fire copy 5')

# Start of Turn
st = part('fire', 'start')
img = without(st, [find(st, 'Group 5')])
rich_line(img, [T('Place'), I(fire), T('under you'), T('or', ORANGE), T('place a'), I(fire),
                T('on an empty hex next to a'), I(fire)], START_CX, START_BASE)
img.save(f'{cache}/fire_start.png')

# Abilities: titles and the Flame Dash divider stay, all ability text is redrawn
sk = part('fire', 'skills')
hide = [l for g in sk for b in g if b.kind == 'group' and not b.name.startswith('title')
        for l in b.descendants() if l.kind in ('type', 'smartobject')]
img = without(sk, hide)
centred(img, [[I(move), T('2 in a line,')], [T('you may ignore')], [T('terrain you move')], [T('over.')]], CX[0], SK_MID)
lines_at(img, [[I(move), T('3 in a line')]], CX[1], 795, 46)
lines_at(img, [[T('place'), I(fire), T('under')], [T('you.')]], CX[1], 905, 46)
centred(img, [[T('add'), I(fire), T('to up to')], [T('3'), I(fire), T('groups.')], [I(move), T('freely')], [T('through'), I(fire)]], CX[2], SK_MID)
lines_at(img, [[T('place 3'), I(fire), T('in a')], [T('line from')]], CX[3], 812, 46)
img.alpha_composite(fire_el, (round(CX[3] - fire_el.width / 2), 868))
img.save(f'{cache}/fire_skills.png')

# Restrictions: "Cannot move on [mountain] or [lake]" (no Fog)
rs = part('fire', 'restriction')
img = without(rs, [l for l in rs if l.kind in ('type', 'smartobject') and not l.name.startswith('Restrictions')])
rich_line(img, [T('Cannot move on'), I(mtn), T('or'), I(lake)], RES_CX, 1544)
img.save(f'{cache}/fire_restriction.png')

# Special Rule
spg = part('fire', 'special')
img = without(spg, [find(spg, 'Group 6')])
lines_at(img, [[T('Replace'), I(forest), T('with'), I(fire), T('when')],
               [T('moving on it')],
               [],
               [T('If you have 4'), I(fire), T('or fewer in')],
               [T('supply, all'), I(move), T('+1')]], 0, 1225, 47, font=SP, left=1770)
img.save(f'{cache}/fire_special.png')
print('water + fire texts done')
