// Print one fast-engine game turn by turn, with how many safe end positions the mover had.
// Usage: BOT=planner|planner2 bun sim/fast/trace.ts [seed-games]
import { FastGame, EL_NAMES, ST, FIRE_T, LAKE, FOREST, MTN, type Opt } from './game';
import { planTurn, planTurn2, greedy, sameOpt, endStates, canWinNextTurn } from './bots';

const bot = process.env.BOT ?? 'planner';
const g = new FastGame('ffa3');
let plan: Opt[] = [];
let line = '';
const fmt = (o: Opt) => `${o.id ?? o.k}${o.h !== undefined ? '@' + o.h : ''}`;
while (!g.over) {
  if (g.stage === ST.SOT) {
    if (line) console.log(line);
    const me = g.cur;
    // Safety census: end positions where the next opponent cannot win on their turn
    const ends = endStates(g).filter(e => !e.g.over);
    const next = g.order[(g.order.indexOf(me) + 1) % 3], next2 = g.order[(g.order.indexOf(me) + 2) % 3];
    let safe = 0, safeBoth = 0;
    const sample = ends.slice(0, 300);
    for (const e of sample) if (!canWinNextTurn(e.g, next)) { safe++; if (!canWinNextTurn(e.g, next2)) safeBoth++; }
    line = `R${Math.floor(g.turns / 3) + 1} ${EL_NAMES[me].padEnd(5)} E${g.pos(0)} W${g.pos(1)} F${g.pos(2)} M${g.minionHex()} fire:${g.count(FIRE_T)} lake:${g.count(LAKE)} | ends ${ends.length}${ends.length > 300 ? ' (300 checked)' : ''}: safe vs ${EL_NAMES[next]} ${safe}, vs both ${safeBoth} |`;
    plan = bot === 'planner2' ? planTurn2(g) : planTurn(g);
  }
  let o: Opt;
  if (g.decider !== g.cur) { o = greedy(g); if (plan.length && sameOpt(plan[0], o)) plan.shift(); }
  else { const want = plan.shift(); o = (want && g.options().find(x => sameOpt(x, want))) ?? greedy(g); }
  line += ' ' + fmt(o);
  g.apply(o);
}
console.log(line);
console.log('WINNER', EL_NAMES[g.winner] ?? 'draw', g.winReason());
