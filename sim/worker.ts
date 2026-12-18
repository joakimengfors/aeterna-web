// Plays games and prints one JSON line per game.
// Usage: BOT=mcts|planner bun sim/worker.ts <mode> <iterations> <games> [seats]
// seats: "all" (default: every seat uses the bot) or a comma list, e.g. "earth" = only Earth uses
// the bot and everyone else plays randomly (used to check the bot is much stronger than random).
import { Sim, newGame, winReason, type Mode, type Opt } from './engine';
import { chooseMcts, chooseRandom, evaluate } from './ai';
import { planTurn, sameOpt } from './planner';

const [mode, iters, games, seats = 'all'] = [process.argv[2] as Mode, Number(process.argv[3]), Number(process.argv[4]), process.argv[5]];
const bot = process.env.BOT ?? 'mcts';

/** Greedy one-step choice for the deciding player (used for forced moves outside a plan). */
function greedy(sim: Sim): Opt {
  const who = sim.gs.turnOrder.indexOf(sim.decider);
  let best = sim.options()[0], bestV = -1;
  for (const o of sim.options()) {
    const c = sim.clone(); c.apply(o);
    const v = c.over ? (c.winners().includes(sim.decider) ? 1 : 0) : evaluate(c)[who];
    if (v > bestV) { bestV = v; best = o; }
  }
  return best;
}

for (let g = 0; g < games; g++) {
  const t0 = performance.now();
  const sim = new Sim(newGame(mode));
  let plan: Opt[] = [];
  while (!sim.over) {
    const smart = seats === 'all' || seats.split(',').includes(sim.decider);
    if (!smart) { sim.apply(chooseRandom(sim)); continue; }
    if (bot !== 'planner') { sim.apply(chooseMcts(sim, { iterations: iters, c: 0.7 })); continue; }

    if (sim.stage.s === 'sot' || sim.stage.s === 'air-keep') plan = planTurn(sim);
    if (sim.decider !== sim.gs.currentPlayer) {
      // Forced move during someone else's turn: the plan already assumed this greedy reply
      const o = greedy(sim);
      if (plan.length && sameOpt(plan[0], o)) plan.shift();
      sim.apply(o);
      continue;
    }
    const want = plan.shift();
    const opts = sim.options();
    const match = want && opts.find(x => sameOpt(x, want));
    sim.apply(match ?? greedy(sim));
  }
  console.log(JSON.stringify({
    mode, bot, seats, iters, winner: sim.gs.winner ?? null, winners: sim.winners(), draw: sim.draw,
    reason: winReason(sim), turns: sim.turns, rounds: Math.ceil(sim.turns / sim.gs.turnOrder.length),
    sec: +((performance.now() - t0) / 1000).toFixed(2),
  }));
}
