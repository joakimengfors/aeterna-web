// Plays games on the fast engine and prints one JSON line per game.
// Usage: BOT=planner|mcts bun sim/fast/worker.ts <mode> <iterations> <games> [seats]
// seats: "all" (default) or a comma list of elementals that use the bot; the others play randomly.
import { FastGame, EL_NAMES, rulesFromEnv, type Mode, type Opt } from './game';
import { planTurn, planTurn2, chooseMcts, chooseRandom, greedy, sameOpt, lastPlan, WEIGHTS } from './bots';
import { ST } from './game';

const [mode, iters, games, seats = 'all'] = [process.argv[2] as Mode, Number(process.argv[3]), Number(process.argv[4]), process.argv[5]];
const bot = process.env.BOT ?? 'planner';
// Per-seat bots for head-to-head tests, e.g. SEATBOTS="fire=planner" (other seats use BOT)
const seatBot: Record<string, string> = Object.fromEntries((process.env.SEATBOTS ?? '').split(',').filter(Boolean).map(x => x.split('=')));
const botFor = (el: number) => seatBot[EL_NAMES[el]] ?? bot;
// Per-seat evaluation versions, e.g. SEATEVAL="water=v1" (default: EVAL or v2)
const seatEval: Record<string, string> = Object.fromEntries((process.env.SEATEVAL ?? '').split(',').filter(Boolean).map(x => x.split('=')));
const evalFor = (el: number) => WEIGHTS[seatEval[EL_NAMES[el]] ?? process.env.EVAL ?? 'v2'];

for (let n = 0; n < games; n++) {
  const t0 = performance.now();
  const g = new FastGame(mode, 240, undefined, rulesFromEnv());
  let plan: Opt[] = [];
  // Turns where the planner could not stop the NEXT opponent from winning (cost >= that opponent's weight)
  let forcedLosses = 0, budgetHits = 0;
  while (!g.over) {
    const smart = seats === 'all' || seats.split(',').includes(EL_NAMES[g.decider]);
    if (!smart) { g.apply(chooseRandom(g)); continue; }
    if (botFor(g.decider) === 'mcts') { g.apply(chooseMcts(g, iters, 0.7, evalFor(g.decider))); continue; }
    if (g.stage === ST.SOT) { plan = botFor(g.cur) === 'planner2' ? planTurn2(g, 8, evalFor(g.cur)) : planTurn(g, undefined, evalFor(g.cur)); if (lastPlan.threats >= (g.order.length === 3 ? 2 : 4)) forcedLosses++; if (lastPlan.checks >= 1000) budgetHits++; }
    if (g.decider !== g.cur) {
      const o = greedy(g, evalFor(g.decider));
      if (plan.length && sameOpt(plan[0], o)) plan.shift();
      g.apply(o);
      continue;
    }
    const want = plan.shift();
    const match = want && g.options().find(x => sameOpt(x, want));
    g.apply(match ?? greedy(g, evalFor(g.cur)));
  }
  console.log(JSON.stringify({
    mode, bot, seatBots: process.env.SEATBOTS ?? '', eval: process.env.EVAL ?? 'v2', seatEval: process.env.SEATEVAL ?? '', rules: process.env.RULES ?? '', label: process.env.LABEL ?? '', seats, iters, engine: 'fast',
    winner: g.winner >= 0 ? EL_NAMES[g.winner] : null, winners: g.winners().map(el => EL_NAMES[el]), draw: g.draw,
    reason: g.winReason(), unstoppableTurns: forcedLosses, budgetHits, turns: g.turns, rounds: Math.ceil(g.turns / g.order.length),
    sec: +((performance.now() - t0) / 1000).toFixed(2),
  }));
}
