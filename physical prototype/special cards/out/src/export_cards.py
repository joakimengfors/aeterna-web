"""Export the Special Ability cards from special_Card.psd.
63 x 88 mm poker size at 300 dpi = 744 x 1039 px (the PSD is 746 x 1038: 1 px trimmed each side, 1 row added).
No bleed (prototype); add it when preparing files for print.
usage: export_cards.py <special_Card.psd> <out dir>"""
import sys, numpy as np
from psd_tools import PSDImage
from PIL import Image
psd, out = sys.argv[1:3]
NAMES = {'back': 'back'}   # the fronts are made by make_cards.py
p = PSDImage.open(psd)
groups = [g for g in p if g.is_group()]
only = [g for g in groups if g.name in NAMES]
for g in only:
    for h in groups: h.visible = (h is g)
    im = p.composite(force=True).convert('RGB')
    a = np.asarray(im)[:, 1:-1]                              # 746 -> 744 wide
    a = np.concatenate([a, a[-1:]], axis=0)                  # 1038 -> 1039 high
    card = Image.fromarray(a)
    name = NAMES.get(g.name, g.name.replace(' ', '-'))
    card.save(f'{out}/special_{name}.png', dpi=(300, 300))
    print(name, card.size)
