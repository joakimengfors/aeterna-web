# Head-to-head: does evaluation v2 (pressure) beat v1? Swap one seat at a time.
cd "$(dirname "$0")/../.."
for el in earth water fire; do
  LABEL="h2h eval: $el=v2 vs v1" EVAL=v1 SEATEVAL="$el=v2" bun sim/run.ts --bot planner --games 300 --modes ffa3 2>/dev/null | head -5
  LABEL="h2h eval: $el=v1 vs v2" EVAL=v2 SEATEVAL="$el=v1" bun sim/run.ts --bot planner --games 300 --modes ffa3 2>/dev/null | head -5
done
