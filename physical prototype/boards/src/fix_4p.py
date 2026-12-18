"""Four-player side changes, rendered into the cache as <element>4p_<part>.png.
Earth: Sprout -> Animate; new Win Condition."""
import sys
from psd_tools import PSDImage
from PIL import Image, ImageDraw, ImageFont
psd, cache, fonts, MINION = sys.argv[1:5]
REG = ImageFont.truetype(f'{fonts}/Montserrat-Regular.ttf', 33)
REG30 = ImageFont.truetype(f'{fonts}/Montserrat-Regular.ttf', 30)
GREEN = (139, 207, 41, 255); WHITE = (255, 255, 255, 255)
p = PSDImage.open(psd)
VP = (0, 0, p.width, p.height)
g8 = [l for l in p if l.name == 'Group 8'][0]
G = {l.name: l for l in g8}
for n, l in G.items(): l.visible = (n == 'earth')
earth, water = G['earth'], G['water']
def find(root, name): return [l for l in root.descendants() if l.name == name][0]
def child(root, name): return [l for l in root if l.name == name][0]

def fit(im, h):
    im = im.crop(im.getbbox())
    return im.resize((max(1, round(im.width * h / im.height)), h), Image.LANCZOS)
_m = Image.open(MINION).convert('RGBA')
ic = {
    'minion': fit(_m, 40), 'minion_big': fit(_m, 46),
    'mountain': find(earth, 'mountain').composite().convert('RGBA'),
    'water': fit(find(earth, 'Group 2 copy').composite().convert('RGBA'), 52),
    'fire': find(earth, 'fire').composite().convert('RGBA'),
    'forest': find(earth, 'forest copy 5').composite().convert('RGBA'),
}
water.visible = True
ic['fire_el'] = fit(find(water, 'fire copy 14').composite().convert('RGBA'), 54)
water.visible = False
for k, v in ic.items(): print('icon', k, v.size)

PAD = 7
def measure(items):
    sp = REG.getlength(' ')
    ws = [REG.getlength(v) if k == 't' else ic[v].width + 2 * PAD for k, v, c in items]
    return ws, sum(ws) + sp * (len(items) - 1)

def line(img, items, cx, baseline):
    d = ImageDraw.Draw(img)
    sp = REG.getlength(' ')
    ws, total = measure(items)
    x = cx - total / 2
    capH = -REG.getbbox('H', anchor='ls')[1]
    for (k, v, c), w in zip(items, ws):
        if k == 't':
            d.text((x, baseline), v, font=REG, fill=c, anchor='ls')
        else:
            im = ic[v]
            img.alpha_composite(im, (round(x + PAD), round(baseline - capH / 2 - im.height / 2)))
        x += w + sp

def block(img, lines, cx, cy, lh):
    top = cy - lh * len(lines) / 2
    capH = -REG.getbbox('H', anchor='ls')[1]
    for i, items in enumerate(lines):
        line(img, items, cx, top + i * lh + lh / 2 + capH / 2)

T = lambda s, c=WHITE: ('t', s, c)
I = lambda n: ('i', n, None)

# ---- Animate (4th ability): titles are drawn later by layout.py
sk = child(earth, 'skills')
titles = [l for l in sk.descendants() if l.kind == 'type' and l.parent.name.startswith('title')]
sprout = find(child(sk, 'skill4'), 'Group 3 copy 2')
img = Image.open(f'{cache}/earth_skills_common.png').convert('RGBA')   # Uproot, Raise Mountain, Landslide
lines = [[T('Replace a'), I('mountain')],
         [T('with a'), I('minion')],
         [T('or', GREEN), T('move your')],
         [I('minion'), T('1 space')]]
for it in lines: print('animate line width', round(measure(it)[1]))
block(img, lines, (2044 + 2376) / 2, 872, 47)
img.save(f'{cache}/earth4p_skills.png')

# ---- Win Condition: "[minion] or [water] catch [fire elemental] / or remove all [fire]"
win = child(earth, 'wincon')
hide = [l for l in win if l.kind == 'type' and 'Can not' in (l.text or '')] + \
       [find(win, 'forest copy 5'), find(win, 'Group 2 copy')]
for l in hide: l.visible = False
img = win.composite(viewport=VP).convert('RGBA')
for l in hide: l.visible = True
lines = [[I('minion_big'), T('or'), I('water'), T('catch'), I('fire_el')],
         [T('or', GREEN), T('remove all'), I('fire')],
         [T('or', GREEN), T('have 3'), I('forest'), T('in play')]]
for it in lines: print('win line width', round(measure(it)[1]))
block(img, lines, (1007 + 1685) / 2, (1155 + 1349) / 2 + 4, 52)
img.save(f'{cache}/earth4p_wincon.png')

# ---- Water Win Condition: "Catch [fire elemental] or remove all [fire] / or have 3 [forest] in play"
for n, l in G.items(): l.visible = (n == 'water')
BLUE = (63, 217, 255, 255)
win = child(water, 'wincon')
hide = [l for l in win if l.kind == 'type' and (l.text or '').strip() == 'Catch'] + [find(win, 'fire copy 14')]
for l in hide: l.visible = False
img = win.composite(viewport=VP).convert('RGBA')
for l in hide: l.visible = True
ic['fire_el2'] = fit(find(water, 'fire copy 14').composite().convert('RGBA'), 56)
lines = [[T('Catch'), I('fire_el2'), T('or', BLUE), T('remove all'), I('fire')],
         [T('or', BLUE), T('have 3'), I('forest'), T('in play')]]
for it in lines: print('water win line width', round(measure(it)[1]))
block(img, lines, (1007 + 1685) / 2, (1155 + 1349) / 2 + 4, 60)
img.save(f'{cache}/water4p_wincon.png')
print('done')
