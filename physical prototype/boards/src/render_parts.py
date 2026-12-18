"""Stage 1: render every part of each elemental board from the PSD into a cache (full canvas RGBA)."""
import sys
from psd_tools import PSDImage
psd, cache = sys.argv[1], sys.argv[2]
p = PSDImage.open(psd)
VP = (0, 0, p.width, p.height)
g8 = [l for l in p if l.name == 'Group 8'][0]
groups = {l.name: l for l in g8}
for el, g in groups.items():
    for n, l in groups.items():
        l.visible = (n == el)
    kids = list(g)
    text = [l for l in kids if l.kind == 'type'][0]
    badge = [l for l in kids if l.kind == 'group' and any(c.name == 'SPECIAL' for c in l)][0]
    parts = {}
    for l in kids:
        if l.kind == 'group' and l is not badge and l.name in ('start', 'skills', 'wincon', 'restriction', 'special'):
            parts[l.name] = l
    parts['flavour'] = text
    parts['badge'] = badge
    for name, l in parts.items():
        l.composite(viewport=VP).convert('RGBA').save(f'{cache}/{el}_{name}.png')
        print(el, name, flush=True)
    # start box without its text (template for the new Beware!/Hint! box)
    st = parts['start']
    hidden = [c for c in st if c.kind != 'shape']
    for c in hidden: c.visible = False
    st.composite(viewport=VP).convert('RGBA').save(f'{cache}/{el}_startbox.png')
    for c in hidden: c.visible = True
    # base: everything except the parts
    for l in parts.values(): l.visible = False
    p.composite(force=True).convert('RGBA').save(f'{cache}/{el}_base.png')
    for l in parts.values(): l.visible = True
    print(el, 'base', flush=True)
