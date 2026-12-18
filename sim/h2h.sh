# Head-to-head: swap one seat's bot and see whether that seat's win rate goes up.
cd "$(dirname "$0")/.."
for el in earth water fire; do
  SEATBOTS="$el=planner" bun sim/run.ts --bot mcts --iters 4000 --games 300 --modes ffa3 2>/dev/null | head -5
  SEATBOTS="$el=mcts" bun sim/run.ts --bot planner --iters 4000 --games 300 --modes ffa3 2>/dev/null | head -5
done
