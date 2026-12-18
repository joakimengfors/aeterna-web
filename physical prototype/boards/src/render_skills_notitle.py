import sys
from psd_tools import PSDImage
psd, cache = sys.argv[1], sys.argv[2]
p = PSDImage.open(psd)
VP = (0, 0, p.width, p.height)
g8 = [l for l in p if l.name == 'Group 8'][0]
groups = {l.name: l for l in g8}
for el in ('earth', 'water', 'fire', 'wind'):
    for n, l in groups.items(): l.visible = (n == el)
    sk = [l for l in groups[el] if l.name == 'skills'][0]
    titles = []
    for l in sk.descendants():
        if l.kind == 'type' and l.parent.name.startswith('title'):
            titles.append(l)
            ed = l.engine_dict; fs = [f['Name'] for f in l.resource_dict['FontSet']]
            r = ed['StyleRun']['RunArray'][0]['StyleSheet']['StyleSheetData']
            print(el, repr(l.text.strip()), l.bbox, fs[r.get('Font', 0)], round(r.get('FontSize', 0) * l.transform[3], 2),
                  [round(v * 255) for v in r.get('FillColor', {'Values': [0, 0, 0, 0]})['Values'][1:]], flush=True)
    if el in ('earth', 'water'):
        for t in titles: t.visible = False
        sk.composite(viewport=VP).convert('RGBA').save(f'{cache}/{el}_skills.png')
        for t in titles: t.visible = True
