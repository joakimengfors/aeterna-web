# 01 – Token tracker on the player boards

Goal: show on each 120 × 205 mm player board how many of the player's tokens are on
the main board, because the count triggers effects.

## Design (v2): marker track inside the board
30 mm token slots don't fit on a 120 × 205 board (Fire alone would need ~360 mm),
so each track uses one small marker (8 mm wooden cube or disc in the element's
colour) on 10 mm spaces. The track sits in the dark box bottom-left of the art,
where the placeholder flavour text was (same text on every board). The name stays.
The SPECIAL badge moves out of the box to sit level with the four abilities,
just left of the first ability box (as on the older boards).

| Board | Track | Highlighted spaces |
|---|---|---|
| Earth (Kaijom) | Forest 1–3 | 1–2 footprints (Smoke Dash +1 per Forest), 3 trophy (win) |
| Earth (Kaijom) | Mountain 1–4 | all footprints (Firestorm moves = number of Mountains) |
| Water (Nitsuji) | Lake 1–5 | 5 Fog (last Lake placed → place second Fog) |
| Fire (Krakatoa) | Fire 1–12 (two rows of 6) | 8–11 footprints (4 or fewer in supply → +1 move), 12 trophy |

Numbers = tokens of that type on the main board. When the count is 0, the marker
rests on the token icon at the start of the row. Setup in Scenario 1: Forest on the
icon, Mountain 1, Lake 1, Fire 1.
Whenever a token is placed or removed (including by another player), move that track's marker.

## Files
- `src/make_tracker.py`: the generator. Run `python make_tracker.py` in `src/`. Sizes and positions are mm knobs at the top.
- `out/tracker_<element>_psd-overlay.png`: full PSD canvas (2421 × 2025 px, 300 dpi), transparent. Put it on top in `Elemental_cards_120x205.psd`, then hide that element's `Rectangle 6 copy 2`, the name/flavour text layer and its `special` badge group (the overlay contains a moved copy of the badge).
- `out/tracker_<element>_board-overlay.png`: the same, cropped to the 205 × 120 mm board.
- `out/preview_<element>.png`, `out/preview_all.png`: finished-board previews.
- `src/base_<element>.png`: PSD renders without the flavour box (psd-tools, used for the previews).

## Hex & token size (main board 400 × 400 mm)
Measured on `public/assets/board.png` (1722 px = 400 mm):
- Hex (pointy-top): **≈ 46 mm flat-to-flat**, ≈ 53 mm point-to-point, rows 40 mm apart.
- Suggested token: **30 mm** (≈ 65 % of the hex; digital prototype is 63–78 %).

## v1 (dropped)
A strip of token seats under the board. It doesn't work at 120 mm board height with 30 mm tokens.
