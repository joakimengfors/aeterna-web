# 02 – Token slots: the supply itself is the tracker

> **Superseded by `04-fit-120x205`.** These concepts make the board taller (and use 12 Fire tokens); the board must stay 205 × 120 mm.

Unlike `01-token-tracker` (a marker you have to remember to move), here the supply
tokens sit on numbered seats. You take tokens out in order, so you can't forget to
update the track.

**How a seat works (all concepts)**
- Seat N shows what is true once N tokens of that type are on the main board.
- Take tokens in seat order (1, 2, 3 …). The seat you just emptied shows what's now active:
  footprints = bonus movement, trophy = win, Fog = also place the second Fog.
- A token that comes back (destroyed, etc.) goes into the highest-numbered empty seat.
- Setup: tokens already on the main board leave their seats empty (Fire 1, Mountain 1, Lake 1).
- Water: the second Fog rides on top of Lake 5, so it comes along with the last Lake.

Previews show mid-game: Forest 2, Mountain 2, Lake 3, Fire 8 on the main board.
Token size is estimated at **28 mm** from the photo (`TOKEN_D` in the script). Hex is 46 mm.

## Concepts (`out/concept-*.png`)

| | Concept | Board size | Icon hidden until taken? | Notes |
|---|---|---|---|---|
| A | Shingled columns over the art | **120 × 205 (unchanged)** | yes | Tokens overlap like scales in 2 columns. Covers most of the character art and the name. Overlapping tokens are fiddlier to pick up. |
| B | Edge bites | 138 × 205 | partly (small 9 mm cap) | Tokens hang mostly off the edge. Cheapest growth, but the printed cap is small and tokens get bumped. |
| C | Rails 6 + 6 | 184 × 205 | yes | The PSD's original idea. Full seats, the clearest to read. Rails can be separate strips. Largest. |
| D | One fanned rail | 153 × 205 | yes | All 12 Fire in one overlapping row under the board. Earth fits both tracks in one row. |
| E | Table row + edge numbers | 125 × 205 | no (labels always visible) | Closest to your photo. Almost no growth, but the tokens just lie on the table. |
| F | Die-cut notches (your sketch) | 142–164 × 205 | no (label under the notch) | The token sits in the notch, so the notch reads as "empty". Very tactile; one die-cut layer. |
| G | Two-layer wells | 152–184 × 205 | yes | U-wells open to the edge. The printed bottom layer shows the icon; slide the token out. Most "premium" feel (dual-layer, like Terraforming Mars boards). |

Ideas that could still be combined:
- F/G with **shingled** wells (overlapping U-shapes) to fit 12 Fire on a single edge.
- C or G as **separate supply trays** (one per element), so the player board itself stays 120 × 205.
- A with smaller seats only for Earth/Water (7 and 5 tokens fit around the art much more easily than Fire's 12).

## Files
- `src/make_concepts.py`: renders every concept. Run `python make_concepts.py` in `src/`. Concepts are functions `c1_…` to `c7_…`; sizes are mm constants.
- Uses the board renders, badges, icons and fonts from `../01-token-tracker/src`.
