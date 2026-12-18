// How hard do Earth and Water fight Fire's tokens? For each of their turns, compare the Fire tokens
// actually removed with the most that could have been removed that turn.
// Usage: BOT=planner|mcts bun sim/fast/denial.ts [games] [iters]
import { FastGame, EARTH, WATER, FIRE, FIRE_T, ST, EL_NAMES, type Opt } from './game';
import { planTurn, chooseMcts, greedy, sameOpt, endStates } from './bots';

const games = Number(process.argv[2] ?? 30), iters = Number(process.argv[3] ?? 4000);
const bot = process.env.BOT ?? 'planner';
const stat = { [EARTH]: { turns: 0, removed: 0, possible: 0, missed: 0 }, [WATER]: { turns: 0, removed: 0, possible: 0, missed: 0 } } as any;
const wins: Record<string, number> = {};
for (let n = 0; n < games; n++) {
  const g = new FastGame('ffa3');
  let plan: Opt[] = [];
  let before = -1, maxRemove = 0, who = -1;
  while (!g.over) {
    if (g.stage === ST.SOT) {
      if (who >= 0) { // close the previous Earth/Water turn
        const removed = Math.max(0, before - g.count(FIRE_T));
        stat[who].turns++; stat[who].removed += removed; stat[who].possible += maxRemove; if (removed < maxRemove) stat[who].missed++;
      }
      who = g.cur === EARTH || g.cur === WATER ? g.cur : -1;
      if (who >= 0) {
        before = g.count(FIRE_T);
        maxRemove = 0;
        for (const e of endStates(g)) if (!e.g.over) maxRemove = Math.max(maxRemove, before - e.g.count(FIRE_T));
      }
      if (bot === 'planner') plan = planTurn(g);
    }
    if (bot === 'mcts') { g.apply(chooseMcts(g, iters)); continue; }
    if (g.decider !== g.cur) { const o = greedy(g); if (plan.length && sameOpt(plan[0], o)) plan.shift(); g.apply(o); continue; }
    const want = plan.shift();
    const match = want && g.options().find(x => sameOpt(x, want));
    g.apply(match ?? greedy(g));
  }
  const w = g.winner >= 0 ? EL_NAMES[g.winner] + ': ' + g.winReason() : 'draw';
  wins[w] = (wins[w] ?? 0) + 1;
}
for (const el of [EARTH, WATER]) {
  const s = stat[el];
  console.log(`${EL_NAMES[el].padEnd(5)} turns ${s.turns}: removed ${(s.removed / s.turns).toFixed(2)} Fire/turn, could have removed ${(s.possible / s.turns).toFixed(2)}; removed less than possible on ${(100 * s.missed / s.turns).toFixed(0)}% of turns`);
}
console.log(wins);
