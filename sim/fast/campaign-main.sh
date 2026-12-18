# Main runs with evaluation v2, then rule variants.
cd "$(dirname "$0")/../.."
run() { bun sim/run.ts "$@" --modes ffa3 2>/dev/null | head -6; }
LABEL="Planner (v2)" run --bot planner --games 600
LABEL="MCTS 4k (v2)" run --bot mcts --iters 4000 --games 600
LABEL="Planner, Water = MCTS 4k (v2)" SEATBOTS="water=mcts" run --bot planner --iters 4000 --games 600
LABEL="Variant: Firestorm max 2" RULES="firestormMax=2" run --bot planner --games 300
LABEL="Variant: Fire bonus at 3" RULES="fireBonusAt=3" run --bot planner --games 300
LABEL="Variant: Uproot 4 (5 with Forest)" RULES="uprootBase=4,uprootForest=5" run --bot planner --games 300
LABEL="Variant: Firestorm 2 + Uproot 4" RULES="firestormMax=2,uprootBase=4,uprootForest=5" run --bot planner --games 300
