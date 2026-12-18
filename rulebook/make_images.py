"""Copy the art the HTML rulebook uses into rulebook/img/, at a size for a page.

Sources: the game's own art in public/assets/, and pages of the 2023 rulebook
(E:/keep/Aeterna - Clash of Elements/rulebook/) for the cover, the scenario maps,
the compass and the Firewall and shore examples. Rerun after the art changes.
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "public" / "assets"
OLD = Path("E:/keep/Aeterna - Clash of Elements/rulebook")
OUT = ROOT / "rulebook" / "img"


def save(img, name, width):
    if img.width > width:
        img = img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)
    if name.endswith(".jpg"):
        img.convert("RGB").save(OUT / name, quality=88)
    else:
        img.save(OUT / name, optimize=True)


def circle(name):
    """The token art is square; the printed tokens are round."""
    from PIL import ImageDraw
    img = Image.open(OUT / name).convert("RGBA")
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, img.width - 1, img.height - 1), fill=255)
    img.putalpha(mask)
    img.save(OUT / name, optimize=True)


def main():
    OUT.mkdir(parents=True, exist_ok=True)

    # icons, used inline in the text and in the component list
    for src, name in [
        ("tokens/fire-token.png", "fire.png"),
        ("tokens/lake-token.png", "lake.png"),
        ("tokens/forest-token.png", "forest.png"),
        ("tokens/fog.png", "fog.png"),
        ("tokens/mountain.png", "mountain.png"),
        ("meeples/stone-minion.png", "minion.png"),
        ("meeples/earth-elemental.png", "earth.png"),
        ("meeples/water-elemental.png", "water.png"),
        ("meeples/fire-elemental.png", "fire-elemental.png"),
        ("meeples/air-elemental.png", "air.png"),
        ("aeterna_logo.png", "logo.png"),
    ]:
        save(Image.open(ASSETS / src), name, 240)
    for name in ["fire.png", "lake.png", "forest.png"]:
        circle(name)

    # player boards
    for src in ["kaijom", "nitsuji", "krakatoa", "aeterna", "aethora"]:
        save(Image.open(ASSETS / f"{src}.png"), f"board-{src}.jpg", 1400)

    # character art for the section heads
    for el in ["earth", "water", "fire", "air", "aeterna"]:
        save(Image.open(ASSETS / "characters" / f"elementals_illustration ({el}).png"), f"art-{el}.png", 700)

    save(Image.open(ASSETS / "board.png"), "board.jpg", 900)

    # from the 2023 rulebook pages (1500 x 1500)
    save(Image.open(OLD / "0-cover.png"), "cover.jpg", 1500)
    save(Image.open(OLD / "4-setup.png").crop((130, 340, 1370, 860)), "scenarios.jpg", 1240)
    save(Image.open(OLD / "15-backside.png").crop((470, 390, 1030, 940)), "compass.jpg", 560)
    save(Image.open(OLD / "13-fireele.png").crop((250, 360, 1250, 1190)), "firewall.jpg", 1000)
    save(Image.open(OLD / "9-waterele.png").crop((550, 1000, 950, 1400)), "shore.jpg", 400)
    save(Image.open(OLD / "6-special.png").crop((650, 960, 850, 1160)), "special.png", 200)


if __name__ == "__main__":
    main()
