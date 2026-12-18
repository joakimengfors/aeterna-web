"""Air board changes: Tempest Barrier -> Evaporation, new Change Bearing, shorter Special Rule.
Writes cache/wind_skills.png (without titles; layout.py draws them) and cache/wind_special.png."""
import sys
from psd_tools import PSDImage
from PIL import Image, ImageDraw, ImageFont
psd, cache, fonts = sys.argv[1:4]
F = lambda n: ImageFont.truetype(f'{fonts}/Montserrat-Regular.ttf', n)
WHITE = (255, 255, 255, 255)
p = PSDImage.open(psd)
VP = (0, 0, p.width, p.height)
g8 = [l for l in p if l.name == 'Group 8'][0]
G = {l.name: l for l in g8}
def find(root, name): return [l for l in root.descendants() if l.name == name][0]
def child(root, name): return [l for l in root if l.name == name][0]
for n, l in G.items(): l.visible = (n == 'earth')
ic = {'lake': find(G['earth'], 'water copy').composite().convert('RGBA')}
for n, l in G.items(): l.visible = (n == 'wind')
wind = G['wind']
sk = child(wind, 'skills')
ic['move'] = find(child(sk, 'skill1'), 'move').composite().convert('RGBA')
ic['air1'] = find(child(sk, 'skill1'), 'wind').composite().convert('RGBA')
spg = child(wind, 'special')
ic['fire'] = find(spg, 'fire copy 4').composite().convert('RGBA')
ic['air'] = find(spg, 'wind copy 3').composite().convert('RGBA')

PAD = 6
def units(text):
    out = []
    for w in text.split(' '):
        if w.startswith('['):
            name, rest = w[1:].split(']'); out.append(('i', name))
            if rest: out.append(('p', rest))
        else: out.append(('t', w))
    return out
def wrap(text, font, width):
    spc = font.getlength(' ')
    lines, cur, cw = [], [], 0
    for k, v in units(text):
        w = ic[v].width + 2 * PAD if k == 'i' else font.getlength(v)
        glue = k == 'p'
        add = w + (0 if not cur or glue else spc)
        if cur and not glue and cw + add > width:
            lines.append((cur, cw)); cur, cw = [], 0; add = w
        cur.append((k, v, w, glue)); cw += add
    lines.append((cur, cw))
    return lines
def draw(img, paras, font, x0, width, top, lh, pgap, align):
    d = ImageDraw.Draw(img)
    spc = font.getlength(' ')
    capH = -font.getbbox('H', anchor='ls')[1]
    y = top
    for para in paras:
        for line, cw in wrap(para, font, width):
            base = y + lh / 2 + capH / 2
            x = x0 + (width - cw) / 2 if align == 'c' else x0
            for j, (k, v, w, glue) in enumerate(line):
                if j and not glue: x += spc
                if k == 'i':
                    im = ic[v]; img.alpha_composite(im, (round(x + PAD), round(base - capH / 2 - im.height / 2)))
                else:
                    d.text((x, base), v, font=font, fill=WHITE, anchor='ls')
                x += w
            y += lh
        y += pgap
def height(paras, font, width, lh, pgap):
    return sum(len(wrap(p, font, width)) for p in paras) * lh + (len(paras) - 1) * pgap

def fitted(paras, width, max_h, sizes=(33, 32, 31, 30, 29, 28)):
    for s in sizes:
        f = F(s); lh = round(s * 1.36)
        h = height(paras, f, width, lh, round(s * 0.5))
        if h <= max_h: return f, lh, round(s * 0.5), h
    return f, lh, round(s * 0.5), h

# ---- abilities 2 and 4 (titles hidden; layout.py draws them)
titles = [l for l in sk.descendants() if l.kind == 'type' and l.parent.name.startswith('title')]
old = [find(child(sk, 'skill1'), 'Group 3'), find(child(sk, 'skil2'), 'Group 3'), find(child(sk, 'skill4'), 'Group 3')]
for l in titles + old: l.visible = False
img = sk.composite(viewport=VP).convert('RGBA')
for l in titles + old: l.visible = True
BODY_TOP, BODY_BOT = 730, 1010
# Wind Shear: same line breaks as the PSD ("Add [air] to / the hex, [move] them / 3 spaces")
f = F(33); lh = 46
draw(img, ['Add [air1] to', 'the hex, [move] them', '3 spaces'], f, 1009 + 8, (1341 - 1009) - 16, (BODY_TOP + BODY_BOT) / 2 - 3 * lh / 2, lh, 0, 'c')
for (x0, x1), paras in (((1355, 1687), ['[move] 2. If you end on a [lake], return it to the supply.']),
                        ((2044, 2376), ['Change the direction of the wind, then move any piece 1 space with the wind, if allowed.'])):
    width = (x1 - x0) - 56
    f, lh, pg, h = fitted(paras, width, 262, sizes=(33, 32, 31, 30, 29, 28, 27))
    print('ability text size', f.size, 'height', h)
    draw(img, paras, f, x0 + 28, width, (BODY_TOP + BODY_BOT) / 2 - h / 2, lh, pg, 'c')
img.save(f'{cache}/wind_skills.png')

# ---- Special Rule without the "moves through you" sentence
txt = child(spg, 'Group 6')
txt.visible = False
img = spg.composite(viewport=VP).convert('RGBA')
txt.visible = True
paras = ['Does not block movement for other players. If you move on [fire], place a [fire] under you at the end of your movement.',
         'If 2 [air] walk into a player, move that player in the direction of the wind.']
x0, width = 1764, 2330 - 1764
f, lh, pg, h = fitted(paras, width, 330)
print('special text size', f.size, 'height', h)
draw(img, paras, f, x0, width, (1160 + 1640) / 2 - h / 2, lh, pg, 'l')
img.save(f'{cache}/wind_special.png')
print('done')
