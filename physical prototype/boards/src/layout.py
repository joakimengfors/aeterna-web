"""Stage 2: re-lay out the rules panel from the cached parts and add a Beware!/Hint! box.
usage: layout.py <cache> <icons dir> <out dir> [box_h]"""
import sys, numpy as np
from PIL import Image, ImageDraw, ImageFont

CACHE, ICONS, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
BOX_H = int(sys.argv[4]) if len(sys.argv) > 4 else 300
FONTS = sys.argv[0].rsplit('/', 1)[0] + '/fonts'
REG, BOLD = f'{FONTS}/Montserrat-Regular.ttf', f'{FONTS}/Montserrat-Bold.ttf'
TOP, BOT = 288, 1705
# a board key is the element, plus '4p' for the four-player side (Air only exists in 4p)
ELS = ['earth', 'water', 'fire', 'earth4p', 'water4p', 'fire4p', 'wind', 'aeterna']
def base(key): return key[:-2] if key.endswith('4p') else key
def variant(key): return '4p' if key.endswith('4p') or key in ('wind', 'aeterna') else '3p'
OUTNAME = {'earth': 'earth', 'water': 'water', 'fire': 'fire', 'wind': 'air', 'aeterna': 'aeterna'}
COLOR = {'earth': (139, 207, 41), 'water': (63, 217, 255), 'fire': (255, 114, 0), 'wind': (59, 255, 225), 'aeterna': (216, 191, 76)}
GOLD = (230, 211, 141)

FLAVOUR = {
    'earth': "Manipulate the land as you see fit \u2013 creating forests or destroying mountains at will \u2013 to exert your seismic command over Aeterna and carve a path to victory.",
    'water': "Your unrivaled mastery of the sea and skies will serve you well, as you summon mystifying fog and torrential floods to inundate the land with your influence.",
    'fire':  "You are heat and light, incarnate. Spread your flames with scorching speed, and reduce Aeterna to a mere effigy of your unquenchable power.",
    'wind':  None,
    # placeholder text from the current Aeterna board (public/assets/aeterna.png)
    'aeterna': "For eons, Aeterna has thrived in perfect balance. Insert epic sounding intro and history here. And win the game or don't.",
}
NAMES = {'aeterna': 'Aeterna'}   # boards whose name is not in the PSD
# paragraphs; [name] = icon from rulebook/img
TIPS = {
    'earth': (["Try not to end your turn within range of the Fire Elemental [fire-elemental]."],
              ["Use your Mountains [mountain] to protect yourself from the Fire Elemental [fire-elemental].",
               "Use the Stone Minions [minion] and Mountains [mountain] to destroy Fire tokens [fire]."]),
    'water': (["Try not to end your turn one space from the Stone Minion [minion].",
               "Try not to end your turn within range of the Earth Elemental [earth]."],
              ["Use your Fog [fog] to block the Earth Elemental [earth] or to trap the Fire Elemental [fire-elemental]."]),
    'fire':  (["Try not to end your turn one space from the Water Elemental [water], a Lake [lake] or the Fog [fog]."],
              ["Use your Fire [fire] to trap the Earth Elemental [earth]."]),
    'wind':  (None, None),
    'aeterna': (None, None),
}

ABILITIES = {
    'earth': ['Uproot', 'Raise Mountain', 'Landslide', 'Sprout'],
    'water': ['Mosey', 'Conjure Lakes', 'Ocean Surf', 'Re-Materialize'],
}
ABILITIES['water4p'] = ABILITIES['water']
ABILITIES['wind'] = ['Wind Shear', 'Evaporation', 'Gale-force Wind', 'Change Bearing']
ABILITIES['earth4p'] = ['Uproot', 'Raise Mountain', 'Landslide', 'Animate']
TITLE_CX = [1173.5, 1519, 1864.5, 2207.5]   # centres of the four title bars
TITLE_BASE = 689                            # baseline of the PSD titles

import os
for _d in (COLOR, FLAVOUR, TIPS, OUTNAME):
    for _k in ELS:
        if _k not in _d: _d[_k] = _d[base(_k)]
def load(el, part):
    f = f'{CACHE}/{el}_{part}.png'
    if not os.path.exists(f): f = f'{CACHE}/{base(el)}_{part}.png'
    im = Image.open(f).convert('RGBA')
    if part == 'skills' and el in ABILITIES:   # cache has these rendered without titles
        d = ImageDraw.Draw(im)
        f = ImageFont.truetype(BOLD, 30)
        for cx, name in zip(TITLE_CX, ABILITIES[el]):
            d.text((cx, TITLE_BASE), name, font=f, fill=(228, 228, 228, 255), anchor='ms')
    return im

def vbbox(img):
    a = np.asarray(img)[..., 3]
    ys = np.where((a > 8).any(axis=1))[0]
    xs = np.where((a > 8).any(axis=0))[0]
    return xs[0], ys[0], xs[-1] + 1, ys[-1] + 1

def runs_of(a):
    same = np.zeros(a.shape[0], bool)
    same[1:] = np.abs(a[1:].astype(int) - a[:-1].astype(int)).max(axis=(1, 2)) <= 6
    runs, i = [], 0
    while i < len(same):
        if same[i]:
            j = i
            while j < len(same) and same[j]: j += 1
            runs.append((i, j)); i = j
        else: i += 1
    return runs

KEEP = 0.18
TINT = float(sys.argv[5]) if len(sys.argv) > 5 else 0.14   # keep at least this share of every empty run (and >= 10 px)
def cap(img):
    return sum(max(0, (j - i) - max(10, int((j - i) * KEEP))) for i, j in runs_of(np.asarray(img)))

def resize_v(img, h):
    """Cut (or repeat) rows that are pure empty space so the image is h tall."""
    a = np.asarray(img)
    runs = runs_of(a)
    d = a.shape[0] - h
    if d == 0: return img
    if d < 0:   # grow: repeat the middle row of the longest run
        i, j = max(runs, key=lambda r: r[1] - r[0])
        m = (i + j) // 2
        return Image.fromarray(np.concatenate([a[:m], np.repeat(a[m:m+1], -d, 0), a[m:]]), 'RGBA')
    caps = [max(0, (j - i) - max(10, int((j - i) * KEEP))) for i, j in runs]
    tot = sum(caps)
    assert d <= tot, (d, tot)
    drop, left = set(), d
    for n, ((i, j), c) in enumerate(zip(runs, caps)):
        k = left if n == len(runs) - 1 else min(left, round(d * c / tot))
        k = min(k, c); left -= k
        m = (i + j) // 2
        drop.update(range(m - k // 2, m - k // 2 + k))
    if left > 0:   # rounding leftovers
        for (i, j), c in zip(runs, caps):
            for y in range(i, j):
                if left == 0: break
                if y not in drop and sum(1 for z in range(i, j) if z in drop) < c:
                    drop.add(y); left -= 1
    keep = [y for y in range(a.shape[0]) if y not in drop]
    return Image.fromarray(a[keep], 'RGBA')

# ---------------------------------------------------------------- rich text
_icons = {}
def icon(name, h):
    k = (name, h)
    if k not in _icons:
        im = Image.open(f'{ICONS}/{name}.png').convert('RGBA')
        im = im.crop(im.getbbox())
        _icons[k] = im.resize((max(1, round(im.width * h / im.height)), h), Image.LANCZOS)
    return _icons[k]

def tokens(par):
    out = []
    for w in par.split(' '):
        if w.startswith('['):
            name, rest = w[1:].split(']')
            out.append(('i', name)); 
            if rest: out.append(('p', rest))   # punctuation glued to the icon
        else:
            out.append(('t', w))
    return out

def units(par, font, ih):
    """Words; an icon (and punctuation after it) sticks to the word before it."""
    sp = font.getlength(' ')
    out = []
    for kind, v in tokens(par):
        w = icon(v, ih).width if kind == 'i' else font.getlength(v)
        if kind in ('i', 'p') and out:
            out[-1].append((kind, v, w, kind == 'p'))
        else:
            out.append([(kind, v, w, False)])
    def uw(u):
        return sum(w for _, _, w, _ in u) + sp * sum(1 for i, t in enumerate(u) if i and not t[3])
    return [(u, uw(u)) for u in out]

def layout_par(par, font, width, ih):
    sp = font.getlength(' ')
    lines, cur, cw = [], [], 0
    for u, w in units(par, font, ih):
        add = w + (sp if cur else 0)
        if cur and cw + add > width:
            lines.append((cur, cw)); cur, cw = [], 0; add = w
        cur.append(u); cw += add
    lines.append((cur, cw))
    return lines

def block_height(pars, font, width, lh, ih, pgap):
    n = sum(len(layout_par(p, font, width, ih)) for p in pars)
    return n * lh + (len(pars) - 1) * pgap

OR_COLOR = None
def draw_block(img, pars, font, x0, width, y0, lh, ih, pgap, fill=(255, 255, 255, 255)):
    d = ImageDraw.Draw(img)
    sp = font.getlength(' ')
    y = y0
    for p in pars:
        for line, cw in layout_par(p, font, width, ih):
            x = x0 + (width - cw) / 2
            base = y + lh * 0.72
            for ui, u in enumerate(line):
                if ui: x += sp
                for ti, (kind, v, w, glue) in enumerate(u):
                    if ti and not glue: x += sp
                    if kind == 'i':
                        ic = icon(v, ih)
                        img.alpha_composite(ic, (round(x), round(base - font.size * 0.36 - ih / 2)))
                    else:
                        d.text((x, base), v, font=font, fill=(OR_COLOR + (255,)) if (v == 'or' and OR_COLOR) else fill, anchor='ls')
                    x += w
            y += lh
        y += pgap

def tips_box(el, box, h):
    """box = startbox template cropped; returns the Beware!/Hint! box at height h."""
    a = np.asarray(box)
    HC = 20                                   # rows cut from the header bar (75 -> 55 px)
    c0 = 11 + PAD_GLOW_Y + 4
    box = Image.fromarray(np.concatenate([a[:c0], a[c0 + HC:]]), 'RGBA')
    b = resize_v(box, h)
    hdr_top, hdr_h = 11 + PAD_GLOW_Y, 75 - HC
    # highlight: tint the inside of the box with the element colour
    a = np.asarray(b).astype(float)
    ix0, iy0, ix1, iy1 = 4 + PAD_GLOW_X, hdr_top + hdr_h, b.width - 4 - PAD_GLOW_X, b.height - 4 - PAD_GLOW_Y
    reg = a[iy0:iy1, ix0:ix1]
    m = (reg[..., 3:4] > 100)
    reg[..., 3:4] = np.where(m, np.maximum(reg[..., 3:4], 235), reg[..., 3:4])
    col = np.array(COLOR[el], float)
    t = TINT
    reg[..., :3] = np.where(m, reg[..., :3] * (1 - t) + col * t, reg[..., :3])
    b = Image.fromarray(a.clip(0, 255).astype(np.uint8), 'RGBA')
    inner_x0, inner_x1 = 12 + PAD_GLOW_X, b.width - 12 - PAD_GLOW_X
    mid = (inner_x0 + inner_x1) / 2
    beware, hint = TIPS[el]
    d = ImageDraw.Draw(b)
    tf = ImageFont.truetype(BOLD, 33)
    body_top = hdr_top + hdr_h
    body_bot = b.height - PAD_GLOW_Y - 14
    if beware is None:
        beware, hint = ["Beware! text to come"], ["Hint! text to come"]
        fill = (150, 150, 150, 255)
    else:
        fill = (255, 255, 255, 255)
    # pick the split and size so both columns fit and look balanced
    best = None
    for size in (33, 32, 31, 30, 29, 28, 27, 26, 25):
        f = ImageFont.truetype(REG, size)
        lh, ih, pg = round(size * 1.42), round(size * 1.3), round(size * 0.45)
        for r in np.arange(0.40, 0.68, 0.01):
            split = inner_x0 + (inner_x1 - inner_x0) * r
            wl = split - inner_x0 - 60; wr = inner_x1 - split - 60
            hl = block_height(beware, f, wl, lh, ih, pg); hr = block_height(hint, f, wr, lh, ih, pg)
            score = max(hl, hr)
            if best is None or score < best[0] - 1:
                best = (score, size, split, hl, hr)
        if best[0] <= body_bot - body_top - 24 and best[1] == size:
            break
    score, size, split, hl, hr = best
    f = ImageFont.truetype(REG, size)
    lh, ih, pg = round(size * 1.42), round(size * 1.3), round(size * 0.45)
    # titles in the header bar, centred over each column
    for title, cx in (("Beware!", (inner_x0 + split) / 2), ("Hint!", (split + inner_x1) / 2)):
        d.text((cx, hdr_top + hdr_h / 2), title, font=tf, fill=COLOR[el] + (255,), anchor='mm')
    # divider
    d.line([(split, hdr_top + 12), (split, hdr_top + hdr_h - 12)], fill=COLOR[el] + (110,), width=2)
    d.line([(split, body_top + 16), (split, body_bot - 4)], fill=GOLD + (70,), width=2)
    avail = body_bot - body_top
    global OR_COLOR
    OR_COLOR = None   # 'or' in tips is part of the sentence
    for pars, x0, x1, hh in ((beware, inner_x0, split, hl), (hint, split, inner_x1, hr)):
        draw_block(b, pars, f, x0 + 30, (x1 - x0) - 60, body_top + (avail - hh) / 2, lh, ih, pg, fill)
    fits = score <= avail
    return b, size, fits

# ---------------------------------------------------------------- token tracker
from PIL import ImageFilter
PXMM = 300 / 25.4
TOKCOL = {'fire': (255, 114, 0), 'forest': (139, 207, 41), 'mountain': (176, 158, 122), 'lake': (40, 150, 255)}
# one triangle per token in supply at setup; tokens sit on the table just outside the edge
TRACK = {
    'fire':  {'top': ['fire'] * 6, 'bottom': ['fire+'] * 3 + ['fire+win']},   # last token = win
    'earth': {'top': ['forest', 'forest', 'forest+win'] + ['mountain'] * 3},   # 3rd Forest = win
    'water': {'top': ['lake'] * 3 + ['lake+fog']},
}
TRACK['fire4p'] = dict(TRACK['fire'], left=['fire'] * 2)   # 12 in supply: 2 extra on the left edge, near the top
TRACK['water4p'] = TRACK['water']
TRACK['earth4p'] = TRACK['earth']   # 3 Forests still wins in 4p
SEAT_X = [102.5 + (i - 2.5) * 33 for i in range(6)]    # mm, 33 mm apart (30 mm tokens)
TRI_W, TRI_H, TRI_GAP = 74, 36, 7
LEFT_Y = [24, 57]                                      # mm from the top edge                       # px

GOLD_GLOW = (255, 196, 40)
def triangle(color, up, fog=False, win=False):
    k = 4
    w, h, m = TRI_W * k, TRI_H * k, 70 * k
    halo = GOLD_GLOW if win else color
    im = Image.new('RGBA', (w + 2 * m, h + 2 * m), halo + (0,))   # transparent but glow-coloured: no dark fringes when scaled
    pts = [(m, m + h), (m + w, m + h), (m + w / 2, m)] if up else [(m, m), (m + w, m), (m + w / 2, m + h)]
    glow = Image.new('RGBA', im.size, halo + (0,))
    ImageDraw.Draw(glow).polygon(pts, fill=(GOLD_GLOW if win else color) + (255 if win else 200,))
    glow = glow.filter(ImageFilter.GaussianBlur((11 if win else 7) * k))
    im.alpha_composite(glow)
    if win:   # stronger golden halo (stacked), plus a gold rim
        big = Image.new('RGBA', im.size, GOLD_GLOW + (0,))
        ImageDraw.Draw(big).polygon(pts, fill=GOLD_GLOW + (255,))
        wide = big.filter(ImageFilter.GaussianBlur(26 * k))
        big = big.filter(ImageFilter.GaussianBlur(12 * k))
        for _ in range(4): im.alpha_composite(wide)
        for _ in range(4): im.alpha_composite(big)
        im.alpha_composite(glow)
        ImageDraw.Draw(im).polygon([(x + (x - (m + w / 2)) * 0.20, y + (y - (m + h * (2 / 3 if up else 1 / 3))) * 0.20) for x, y in pts], fill=GOLD_GLOW + (255,))
    d = ImageDraw.Draw(im)
    d.polygon(pts, fill=(20, 16, 18, 255))                       # dark outline
    cx, cy = m + w / 2, m + h * (2 / 3 if up else 1 / 3)
    inner = [(cx + (x - cx) * 0.80, cy + (y - cy) * 0.80) for x, y in pts]
    d.polygon(inner, fill=color + (255,))
    hi = [(cx + (x - cx) * 0.80, cy + (y - cy) * 0.80) for x, y in pts]
    if fog:   # white core = the second Fog rides on this Lake
        core = [(cx + (x - cx) * 0.42, cy + (y - cy) * 0.42) for x, y in pts]
        d.polygon(core, fill=(225, 232, 238, 255))
    im = im.resize((im.width // k, im.height // k), Image.LANCZOS)
    return im, 70

def draw_tracker(board, el):
    if el not in TRACK: return
    for row, seats in TRACK[el].items():
        up = row in ('top', 'left')
        for i, kind in enumerate(seats):
            tok = kind.split('+')[0]
            col = TOKCOL[tok]
            img, m = triangle(col, up, fog=kind.endswith('fog'), win=kind.endswith('win'))
            if row == 'left':   # pointing left, seats 33 mm apart from the top-left corner
                img = img.rotate(90, expand=True)
                cy = TOP + LEFT_Y[i] * PXMM
                board.alpha_composite(img, (round(TRI_GAP - m), round(cy - TRI_W / 2 - m)))
                continue
            cx = SEAT_X[i] * PXMM
            y = TOP + TRI_GAP if up else BOT - TRI_GAP - TRI_H
            board.alpha_composite(img, (round(cx - TRI_W / 2 - m), round(y - m)))

MOVE_ICON = sys.argv[6] if len(sys.argv) > 6 else None

# ---------------------------------------------------------------- per board
parts = ['start', 'skills', 'wincon', 'restriction', 'special']
crops, boxes = {}, {}
for el in ELS:
    for pt in parts + ['startbox']:
        im = load(el, pt)
        bb = vbbox(im)
        boxes[(el, pt)] = bb
        crops[(el, pt)] = im.crop(bb)
G = 14
LIFT = 341 - (288 + 44)            # move the panel up to a 44 px top margin
DROP = (1705 - 44) - 1653          # and let it end 44 px above the bottom edge

def alloc(caps, box_h):
    """How much to take from each box to make room for a box_h tall Beware!/Hint! box."""
    need = box_h + G - LIFT - DROP
    mx = caps['start'] + caps['skills'] + min(caps['wincon'] + caps['restriction'], caps['special'])
    if need > mx:
        box_h -= need - mx; need = mx
    ds = min(caps['start'], round(need * 0.40), 50)   # keep Start of Turn roomy
    left = need - ds
    col_cap = min(caps['wincon'] + caps['restriction'], caps['special'])
    dcol = min(col_cap, round(left * 0.65))
    dk = min(caps['skills'], need - ds - dcol)
    short = need - ds - dcol - dk
    if short > 0:
        extra = min(col_cap - dcol, short); dcol += extra; short -= extra
        extra = min(caps['start'] - ds, short); ds += extra; short -= extra
        extra = min(caps['skills'] - dk, short); dk += extra; short -= extra
    assert short <= 0, f'cannot free {need}px, short {short}'
    dw = min(caps['wincon'], round(dcol * 0.5)); dr = dcol - dw
    if dr > caps['restriction']: dw += dr - caps['restriction']; dr = caps['restriction']
    if dw > caps['wincon']: dr += dw - caps['wincon']; dw = caps['wincon']
    return dict(box=box_h, ds=ds, dk=dk, dw=dw, dr=dr)

def fits(a, caps):
    return a['ds'] <= caps['start'] and a['dk'] <= caps['skills'] and a['dw'] <= caps['wincon'] \
        and a['dr'] <= caps['restriction'] and a['dw'] + a['dr'] <= caps['special']

bcaps = {el: {pt: cap(crops[(el, pt)]) for pt in parts} for el in ELS}
STD = ['earth', 'water', 'fire']          # the shared layout comes from these boards
std = alloc({pt: min(bcaps[el][pt] for el in STD if el in bcaps) for pt in parts}, BOX_H)
LAYOUT = {}
for el in ELS:
    LAYOUT[el] = std if fits(std, bcaps[el]) else alloc(bcaps[el], BOX_H)
    a = LAYOUT[el]
    print(f"{el:8s} box {a['box']}px = {a['box']/300*25.4:.1f} mm; start -{a['ds']}, skills -{a['dk']}, wincon -{a['dw']}, restriction -{a['dr']}" + ('' if a is std else '  (own layout)'))

ref = 'earth'
s_x0, s_y0, s_x1, s_y1 = boxes[(ref, 'start')]
PAD_GLOW_X = boxes[(ref, 'startbox')][0] and (1008 - boxes[(ref, 'startbox')][0])
PAD_GLOW_Y = 341 - boxes[(ref, 'startbox')][1]

scale = 0.8009
ffont = ImageFont.truetype(REG, round(45.83333 * scale))
FLEAD = 66.66666 * scale

import os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tools'))
from psdout import save_psd
os.makedirs(f'{OUT}/psd', exist_ok=True)
for el in ELS:
    board = load(el, 'base')
    LAYERS = [('Background: art, frame, rock', board)]
    def new_layer(name):
        im = Image.new('RGBA', board.size, (0, 0, 0, 0)); LAYERS.append((name, im)); return im
    NAMES_PT = {'start': 'Start of Turn', 'skills': 'Abilities', 'wincon': 'Win Condition',
                'restriction': 'Restrictions', 'special': 'Special Rule'}
    L = LAYOUT[el]; ds, dk, dw, dr, BOX_H = L['ds'], L['dk'], L['dw'], L['dr'], L['box']
    shift = {'start': LIFT, 'skills': ds + LIFT, 'wincon': ds + dk + LIFT, 'restriction': ds + dk + dw + LIFT, 'special': ds + dk + LIFT}
    shrink = {'start': ds, 'skills': dk, 'wincon': dw, 'restriction': dr, 'special': dw + dr}
    if el == 'aeterna':
        shrink['wincon'] = dw + dr
    for pt in parts:
        if el == 'aeterna' and pt == 'restriction': continue
        x0, y0, x1, y1 = boxes[(el, pt)]
        im = resize_v(crops[(el, pt)], (y1 - y0) - shrink[pt])
        new_layer(NAMES_PT[pt]).alpha_composite(im, (x0, y0 - shift[pt]))
    # Beware!/Hint! box: below the restriction box, down to where the old boxes ended
    rx0, ry0, rx1, ry1 = boxes[(el, 'restriction')]
    sx0, sy0, sx1, sy1 = boxes[(el, 'startbox')]
    new_restr_bot = ry1 - shift['restriction'] - dr
    top = new_restr_bot + G - (341 - sy0) + (1362 - ry0) * 0   # glow-aware: startbox bbox includes glow
    h_total = BOX_H + 2 * PAD_GLOW_Y
    tb, size, fits = tips_box(el, crops[(el, 'startbox')], h_total)
    new_layer('Beware! / Hint!').alpha_composite(tb, (sx0, round(new_restr_bot + G - PAD_GLOW_Y)))
    print(el, 'tips font', size, 'fits' if fits else 'DOES NOT FIT')
    # SPECIAL badge: centred on the ability row
    k0 = boxes[(el, 'skills')]
    row_cy = (k0[1] - ds - LIFT + k0[3] - ds - dk - LIFT) / 2
    if el != 'aeterna':   # Aeterna has no Special action
        bimg = load(el, 'badge'); bb = vbbox(bimg)
        new_layer('SPECIAL badge').alpha_composite(bimg, (0, round(row_cy + 22 - (bb[1] + bb[3]) / 2)))
    # flavour text
    fl = load(el if el not in NAMES else 'wind', 'flavour')
    FL = new_layer('Name + flavour text')
    if el in NAMES:   # draw the name ourselves, where the PSD names sit
        a = np.asarray(fl); ys = np.where((a[..., 3] > 40).any(axis=1))[0]
        nf = ImageFont.truetype(BOLD, round(58.33333 * scale))
        ImageDraw.Draw(FL).text((vbbox(fl)[0] + 1, ys[0] - nf.getbbox('A', anchor='ls')[1]), NAMES[el], font=nf, fill=COLOR[el] + (255,), anchor='ls')
    if FLAVOUR[el] is None:
        FL.alpha_composite(fl)
    else:
        a = np.asarray(fl)
        ys = np.where((a[..., 3] > 40).any(axis=1))[0]
        bands, st = [], ys[0]
        for i in range(1, len(ys)):
            if ys[i] != ys[i - 1] + 1: bands.append((st, ys[i - 1])); st = ys[i]
        bands.append((st, ys[-1]))
        nb = bands[0]
        if el not in NAMES:   # keep the PSD's name (bold, coloured)
            FL.alpha_composite(fl.crop((0, nb[0] - 2, fl.width, nb[1] + 3)), (0, nb[0] - 2))
        capH = -ffont.getbbox('Y', anchor='ls')[1]
        baseline = bands[1][0] + capH
        lines, cur = [], ''
        for w in FLAVOUR[el].split():
            t = (cur + ' ' + w).strip()
            if ffont.getlength(t) <= 630: cur = t
            else: lines.append(cur); cur = w
        lines.append(cur)
        d = ImageDraw.Draw(FL)
        x = vbbox(fl)[0] + 1
        for i, ln in enumerate(lines):
            d.text((x, baseline + i * FLEAD), ln, font=ffont, fill=(255, 255, 255, 255), anchor='ls')
    draw_tracker(new_layer('Token tracker'), el)
    flat = board.copy()
    for _, L in LAYERS[1:]: flat.alpha_composite(L)
    # layered PSD (pixel layers; text is not editable)
    save_psd(f'{OUT}/psd/{variant(el)}_{OUTNAME[el]}.psd', (board.width, BOT - TOP),
             [(n, (L.convert('RGB').convert('RGBA') if n.startswith('Background') else L).crop((0, TOP, board.width, BOT))) for n, L in LAYERS])
    im = flat.convert('RGB').crop((0, TOP, board.width, BOT))
    im.save(f'{OUT}/{variant(el)}_{OUTNAME[el]}.png', dpi=(300, 300))
    im.resize((im.width // 2, im.height // 2), Image.LANCZOS).save(f'{OUT}/../_preview_{variant(el)}_{OUTNAME[el]}.png')
