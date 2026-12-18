// ========================================
// Differential test: fast engine vs. the real game logic
// ========================================
// Plays random games in sim/engine.ts (which runs src/game) and sim/fast/game.ts side by side,
// feeding both the same choices. After every decision it compares the available options and
// the full position. Any mismatch is printed with the move history and the test stops.
// Usage: bun sim/fast/diff.ts [games] [mode]

import { Sim, newGame, type Mode } from '../engine';
import { FastGame, EL_NAMES, STAGE_NAMES, MTN, FOREST, FIRE_T, LAKE, OCEAN, MINION, S_MTN, S_FOREST, S_LAKE, S_FOG, S_FIRE, ACTIONS, type Opt } from './game';

const games = Number(process.argv[2] ?? 2000);
const mode = (process.argv[3] ?? 'ffa3') as Mode;

const optKey = (o: Opt) => `${o.k}:${o.h ?? ''}:${o.n ?? ''}:${o.id ?? ''}`;

function sigSlow(sim: Sim): string {
  const gs = sim.gs;
  const hexes: string[] = [];
  for (let h = 1; h <= 41; h++) {
    const hex = gs.getHex(h);
    hexes.push([...hex.tokens].sort().join('+') + (hex.stoneMinion ? '+M' : ''));
  }
  const players = gs.turnOrder.map(t => {
    const p = gs.getPlayer(t);
    return `${t}@${p.hexId} mark=${p.actionMarker ?? ''} sup=${['mountain', 'forest', 'lake', 'fog', 'fire'].map(k => p.supplies[k] ?? 0).join(',')}`;
  });
  const stage = sim.over ? 'over' : sim.stage.s;
  return `${hexes.join('|')}\n${players.join('\n')}\ncur=${gs.currentPlayer} winner=${gs.winner ?? ''} draw=${sim.draw} turns=${sim.turns} stage=${stage}`;
}

function sigFast(g: FastGame): string {
  const hexes: string[] = [];
  for (let h = 1; h <= 41; h++) {
    const t: string[] = [];
    const v = g.hex(h);
    if (v & MTN) t.push('mountain');
    if (v & FOREST) t.push('forest');
    if (v & FIRE_T) t.push('fire');
    if (v & LAKE) t.push('lake');
    if (v & OCEAN) t.push('ocean');
    for (let i = 0; i < g.fog(h); i++) t.push('fog');
    hexes.push(t.sort().join('+') + (v & MINION ? '+M' : ''));
  }
  // Supplies are shared slots in the fast engine; show them per owner like the real engine
  const sup = (el: number) => el === 0 ? [g.supply(S_MTN), g.supply(S_FOREST), 0, 0, 0]
    : el === 1 ? [0, 0, g.supply(S_LAKE), g.supply(S_FOG), 0] : [0, 0, 0, 0, g.supply(S_FIRE)];
  const players = g.order.map(el => `${EL_NAMES[el]}@${g.pos(el)} mark=${ACTIONS[g.marker(el)]} sup=${sup(el).join(',')}`);
  const stage = g.over ? 'over' : STAGE_NAMES[g.stage];
  return `${hexes.join('|')}\n${players.join('\n')}\ncur=${EL_NAMES[g.cur]} winner=${g.winner >= 0 ? EL_NAMES[g.winner] : ''} draw=${g.draw} turns=${g.turns} stage=${stage}`;
}

let decisions = 0;
// Coverage of rare situations, to know the test actually exercised them
const seen: Record<string, number> = {};
const mark = (k: string) => { seen[k] = (seen[k] ?? 0) + 1; };
const t0 = performance.now();
for (let n = 0; n < games; n++) {
  const slow = new Sim(newGame(mode));
  const fast = new FastGame(mode);
  const history: string[] = [];
  while (true) {
    const a = sigSlow(slow), b = sigFast(fast);
    if (a !== b) {
      console.log(`MISMATCH (state) in game ${n} after:\n  ${history.slice(-12).join('\n  ')}\n--- real:\n${a}\n--- fast:\n${b}`);
      process.exit(1);
    }
    if (slow.over) { mark('end:' + (slow.draw ? 'draw' : slow.gs.winner)); if (slow.gs.winner === 'fire' && !slow.gs.getHex(slow.gs.getPlayer('earth').hexId).elemental) mark('earth trapped?'); break; }
    const os = slow.options().map(optKey).sort(), of = fast.options().map(optKey).sort();
    if (os.join(' ') !== of.join(' ')) {
      console.log(`MISMATCH (options) in game ${n}, stage ${slow.stage.s}, ${slow.gs.currentPlayer} after:\n  ${history.slice(-12).join('\n  ')}\n--- real: ${os.join(' ')}\n--- fast: ${of.join(' ')}\n${a}`);
      process.exit(1);
    }
    const opts = slow.options();
    // Bias towards token-placing choices so late-game states (empty supplies) are reached
    const placing = opts.filter(x => x.k !== 'skip' && x.k !== 'done' && x.k !== 'none');
    const pool = Math.random() < 0.7 && placing.length ? placing : opts;
    const o = pool[Math.floor(Math.random() * pool.length)];
    const st = slow.stage.s, gs = slow.gs;
    mark('stage:' + st);
    if (st === 'rm-dest') mark('raise-mountain moves a Mountain');
    if (st === 'cj-src') mark('conjure moves Lakes');
    if (st === 'forced') mark('forced move');
    if ((gs.getPlayer('fire').supplies.fire ?? 0) <= 4) mark('fire bonus active');
    if (st === 'ls-destroy' && o.k === 't') mark('landslide destroys');
    if (gs.getHex(gs.getPlayer('earth').hexId).tokens.includes('fog')) mark('earth on fog');
    history.push(`${slow.gs.currentPlayer} ${slow.stage.s} ${optKey(o)}`);
    slow.apply(o as any);
    fast.apply(o);
    decisions++;
  }
}
console.log(seen);
console.log(`OK: ${games} games, ${decisions} decisions identical (${((performance.now() - t0) / 1000).toFixed(1)}s)`);
