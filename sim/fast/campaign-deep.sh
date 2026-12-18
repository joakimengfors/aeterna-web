# Does looking two turns ahead (planner2) beat the one-turn planner? Swap one seat at a time,
# then a full planner2 baseline.
cd "$(dirname "$0")/../.."
run() { bun sim/run.ts "$@" --modes ffa3 2>/dev/null | head -6; }
for el in fire water earth; do
  LABEL="h2h depth: $el=planner2 vs planner" SEATBOTS="$el=planner2" run --bot planner --games 150
done
LABEL="Planner2 (two-turn, v2)" run --bot planner2 --games 300
for el in fire water earth; do
  LABEL="h2h depth: $el=planner vs planner2" SEATBOTS="$el=planner" run --bot planner2 --games 150
done
