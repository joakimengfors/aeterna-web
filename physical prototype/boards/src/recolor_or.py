"""Colour the word 'or'/'OR' in the element colour where the PSD has it white.
Finds the word's position from the type layer's own render, then tints those pixels in the cached part."""
import sys, numpy as np
from psd_tools import PSDImage
from PIL import Image
psd, cache = sys.argv[1:3]
p = PSDImage.open(psd)
VP = (0, 0, p.width, p.height)
g8 = [l for l in p if l.name == 'Group 8'][0]
G = {l.name: l for l in g8}
COLOR = {'fire': (255, 114, 0), 'wind': (59, 255, 225)}

def words(img, y0, y1, gap=9):
    """Ink clusters (words) on one text line: list of (x0, x1)."""
    a = np.asarray(img)[y0:y1, :, 3]
    cols = np.where((a > 40).any(axis=0))[0]
    out, st = [], cols[0]
    for i in range(1, len(cols)):
        if cols[i] - cols[i - 1] > gap: out.append((st, cols[i - 1])); st = cols[i]
    out.append((st, cols[-1]))
    return out

import os, shutil
def pristine(part_file):
    """Work from the untouched PSD render, so running this twice gives the same result."""
    orig = part_file.replace('.png', '.psd.png')
    if not os.path.exists(orig): shutil.copy(part_file, orig)
    return orig

def tint(part_file, rect, color):
    im = np.asarray(Image.open(pristine(part_file)).convert('RGBA')).astype(float)
    x0, y0, x1, y1 = rect
    r = im[y0:y1, x0:x1]
    lum = r[..., :3].min(axis=2)              # white text = high in every channel
    t = np.clip((lum - 60) / 170, 0, 1)[..., None]
    r[..., :3] = r[..., :3] * (1 - t) + np.array(color) * t
    Image.fromarray(im.clip(0, 255).astype(np.uint8), 'RGBA').save(part_file)

def type_layer(el, group, starts):
    g = [l for l in G[el] if l.name == group][0]
    return [l for l in g.descendants() if l.kind == 'type' and (l.text or '').strip().startswith(starts)][0]

for n, l in G.items(): l.visible = (n == 'fire')
# Fire Win Condition: "Catch [earth] or place all [fire]" -> first word after the Earth icon
t = type_layer('fire', 'wincon', 'Catch'); x0, y0, x1, y1 = t.bbox
w = [c for c in words(t.composite(viewport=VP), y0, y1) if c[0] > 1294][0]
tint(f'{cache}/fire_wincon.png', (w[0] - 2, y0 - 4, w[1] + 3, y1 + 4), COLOR['fire']); print('fire wincon or at', w)
# (Restrictions keep a white 'or': it is part of the sentence, not a choice)
for n, l in G.items(): l.visible = (n == 'wind')
# Air Start of Turn line 1: "... compass token OR spread" -> second-to-last word of line 1
t = type_layer('wind', 'start', 'Remove'); x0, y0, x1, y1 = t.bbox
img = t.composite(viewport=VP)
a = np.asarray(img)[..., 3]
rows = np.where((a[y0:y1] > 40).any(axis=1))[0] + y0
line1_end = rows[0]
while line1_end + 1 in rows: line1_end += 1
w = words(img, rows[0], line1_end + 1)[-2]
tint(f'{cache}/wind_start.png', (w[0] - 2, rows[0] - 4, w[1] + 3, line1_end + 4), COLOR['wind']); print('air start OR at', w)

# Firewall's Fire Elemental icon: see fix_wf.py
