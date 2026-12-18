# Rule variants with the strongest bot mix found so far: Fire = two-turn planner, others = planner (v2).
cd "$(dirname "$0")/../.."
run() { SEATBOTS="fire=planner2" bun sim/run.ts --bot planner --modes ffa3 "$@" 2>/dev/null | head -6; }
LABEL="h2h depth: fire=planner2 vs planner" run --games 300
LABEL="Best mix - Earth: 2 Forests to win" RULES="forestsToWin=2" run --games 300
LABEL="Best mix - Earth: Uproot 4 (5 with Forest)" RULES="uprootBase=4,uprootForest=5" run --games 300
LABEL="Best mix - Earth: 2 Forests + Uproot 4" RULES="forestsToWin=2,uprootBase=4,uprootForest=5" run --games 300
LABEL="Best mix - Fire: Firestorm max 2" RULES="firestormMax=2" run --games 300
LABEL="Best mix - Fire: bonus movement at 3" RULES="fireBonusAt=3" run --games 300
