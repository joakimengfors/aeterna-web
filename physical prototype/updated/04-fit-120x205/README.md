# 04 – All tracker options inside the fixed 205 × 120 mm board

Same options as `02-token-slots`, re-done so that **no board grows**. Every option takes its
space from one or more of these (the overview prints which one, per board):
- **covering the character art**,
- **tightening the rules panel**: rows that are only empty space inside the rule boxes are cut out, and the text keeps its size,
- **scaling the rules panel** (text gets smaller),
- **smaller tokens** (25 mm instead of 28 mm; option 4 only).

Fire = **11 tokens** (1 on the board at setup, 10 in supply): footprints on 7–10
(4 or fewer in supply), trophy on 11. Note: the digital game and `sim/` still use 12.

| # | Option | What it costs (Fire board) |
|---|---|---|
| 1 | Marker track | nothing (uses the flavour-text box) |
| 2 | Columns on the art | art covered |
| 3 | Edge bites | rules tightened ~12 mm |
| 4 | Seat grid, 25 mm tokens | art covered, smaller tokens |
| 5 | Fanned rail | rules tightened ~22 mm + text 94 % (Earth 89 %) |
| 6 | Table row | rules tightened ~2 mm |
| 7 | Die-cut notches | rules tightened ~22 mm + text 98 % (Earth 93 %) |
| 8 | Two-layer wells | art covered, rules text 95 % |
| 9 | Deep edge bites | like 3, but half of each token on the board; a label under each seat shows number + reward even when covered. Rules tightened ~17–22 mm, text 88 % (Earth 84 %, Water 100 %) |

## Files
- `src/make_fit.py`: renders all options → `out/option-<n>_<slug>.png`. The shareable overview is built from it by `../03-options-overview/make_overview.py`.
- `src/bg_<el>.png` (art + background) and `src/rules_<el>.png` (rule boxes, transparent): rendered from the PSD with psd-tools.
