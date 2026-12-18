"""Top-down mockup of the game set up on a table, everything at true scale (4 px per mm).
usage: make_table.py <repo root> <out dir>"""
import sys, numpy as np
from PIL import Image, ImageDraw, ImageFilter
root, out = sys.argv[1:3]
PP = 4                                           # px per mm
P = lambda mm: round(mm * PP)
PT = f'{root}/physical prototype'
A = f'{root}/public/assets'

def load(path, w_mm, h_mm=None):
    im = Image.open(path).convert('RGBA')
    h = P(h_mm) if h_mm else round(im.height * P(w_mm) / im.width)
    return im.resize((P(w_mm), h), Image.LANCZOS)
def tok(name, d=30, round_=True):
    im = Image.open(f'{A}/tokens/{name}').convert('RGBA'); im = im.crop(im.getbbox())
    im = im.resize((P(d), P(d)), Image.LANCZOS)
    if round_: # the token art is square: cut it to a round token
        k = 4; m = Image.new('L', (im.width * k, im.height * k), 0)
        ImageDraw.Draw(m).ellipse((k, k, im.width * k - k, im.height * k - k), fill=255)
        m = m.resize(im.size, Image.LANCZOS)
        im.putalpha(Image.fromarray(np.minimum(np.asarray(im.split()[3]), np.asarray(m))))
    return im
TOK = {'fire': tok('fire-token.png'), 'forest': tok('forest-token.png'), 'lake': tok('lake-token.png'),
       'mountain': tok('mountain.png', round_=False), 'fog': tok('fog.png', 22)}
SEAT_X = [102.5 + (i - 2.5) * 33 for i in range(6)]
OUT = 17                                          # token centre this far outside the board edge (mm)
SEATS = {   # board-local mm (0,0 = top-left of the board as its player reads it)
    'fire':  [('fire', x, -OUT) for x in SEAT_X] + [('fire', SEAT_X[i], 120 + OUT) for i in range(4)],
    'earth': [(k, x, -OUT) for k, x in zip(['forest'] * 3 + ['mountain'] * 3, SEAT_X)],
    'water': [('lake', x, -OUT) for x in SEAT_X[:4]] + [('fog', SEAT_X[3], -OUT)],
    'air':   [],
}
SEATS['fire4p'] = SEATS['fire'] + [('fire', -OUT, y) for y in (24, 57)]

def shadow(dst, im, x, y, off=(6, 10), blur=10, a=140):
    sh = Image.new('RGBA', dst.size, (0, 0, 0, 0))
    m = im.split()[3].point(lambda v: v * a // 255)
    sh.paste(Image.new('RGBA', im.size, (0, 0, 0, 255)), (x + off[0], y + off[1]), m)
    dst.alpha_composite(sh.filter(ImageFilter.GaussianBlur(blur)))
    dst.alpha_composite(im, (x, y))

def table(w_mm, h_mm):
    w, h = P(w_mm), P(h_mm)
    rng = np.random.default_rng(3)
    grain = rng.normal(0, 1, (h, 1)).repeat(w, 1) * 4 + np.sin(np.arange(h)[:, None] / 7 + rng.normal(0, .6, (1, w))) * 3
    base = np.array([38, 24, 18], float)[None, None, :] + grain[..., None]
    yy, xx = np.mgrid[0:h, 0:w]
    vig = 1 - 0.35 * (((xx - w / 2) / (w / 2)) ** 2 + ((yy - h / 2) / (h / 2)) ** 2)
    return Image.fromarray((base * vig[..., None]).clip(0, 255).astype(np.uint8)).convert('RGBA')

def place_board(img, board_png, kind, x_mm, y_mm, flip):
    """Board top-left at (x_mm, y_mm) in table mm. flip: the player sits on the far side."""
    b = load(f'{PT}/boards/{board_png}', 205, 120)
    if flip: b = b.rotate(180)
    shadow(img, b, P(x_mm), P(y_mm))
    for k, lx, ly in SEATS[kind]:
        if flip: lx, ly = 205 - lx, 120 - ly
        t = TOK[k]
        shadow(img, t, P(x_mm + lx) - t.width // 2, P(y_mm + ly) - t.height // 2, off=(3, 5), blur=4, a=160)

def scene(name, mapfile, bottom, top):
    W, H = 900, 840
    img = table(W, H)
    mx, my = (W - 400) / 2 - 40, 225                     # map
    m = load(f'{PT}/map/{mapfile}', 400, 400)
    frame = Image.new('RGBA', (P(412), P(412)), (92, 52, 30, 255))
    ImageDraw.Draw(frame).rectangle((P(2), P(2), P(410), P(410)), outline=(140, 86, 48, 255), width=P(1.5))
    shadow(img, frame, P(mx - 6), P(my - 6), blur=16)
    img.alpha_composite(m, (P(mx), P(my)))
    cx = mx + 200
    for i, (png, kind) in enumerate(bottom):           # players on the near side
        x = cx - 107.5 + (i - (len(bottom) - 1) / 2) * 235
        place_board(img, png, kind, x + 5, my + 400 + 45, False)
    for i, (png, kind) in enumerate(top):              # players on the far side
        x = cx - 107.5 + (i - (len(top) - 1) / 2) * 235
        place_board(img, png, kind, x + 5, my - 45 - 120, True)
    # Special Ability deck and the active card, right of the map
    back = load(f'{PT}/special cards/out/special_back.png', 63, 88)
    card = load(f'{PT}/special cards/out/special_use-any-ability.png', 63, 88)
    sx = mx + 400 + 30
    for j in range(5): shadow(img, back, P(sx) + j, P(my + 60) - j, blur=6)
    shadow(img, card, P(sx), P(my + 175), blur=8)
    img.convert('RGB').save(f'{out}/{name}.png')
    img.convert('RGB').resize((img.width // 2, img.height // 2), Image.LANCZOS).save(f'{out}/{name}_small.png')
    print(name, img.size)

scene('table_4p_2v2', 'map_4p_400x400mm.png',
      bottom=[('4p_earth.png', 'earth'), ('4p_water.png', 'water')],
      top=[('4p_fire.png', 'fire4p'), ('4p_air.png', 'air')])
scene('table_3p', 'map_3p_400x400mm.png',
      bottom=[('3p_earth.png', 'earth'), ('3p_water.png', 'water')],
      top=[('3p_fire.png', 'fire')])
