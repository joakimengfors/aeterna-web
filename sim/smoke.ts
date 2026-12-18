// Random-play smoke test: plays games with uniformly random choices and checks
// that the engine never gets stuck. Usage: bun sim/smoke.ts [games]
import { Sim, newGame, type Mode } from './engine';

const TOTALS: Record<string, [string, number]> = { mountain: ['earth', 4], forest: ['earth', 3], lake: ['water', 5], fog: ['water', 2], fire: ['fire', 11], ocean: ['aeterna', 2] };
function checkTokens(sim: Sim, where: string) {
  for (const [tok, [owner, total]] of Object.entries(TOTALS)) {
    const p = sim.gs.players.get(owner as any);
    if (!p) continue;
    const n = sim.gs.countTokensOnBoard(tok as any) + (p.supplies[tok] ?? 0);
    if (n !== total) throw new Error(`${tok}: ${n} (expected ${total}) after ${where}`);
  }
  for (const [id, hex] of sim.gs.board) {
    const counts: Record<string, number> = {};
    for (const t of hex.tokens) counts[t] = (counts[t] ?? 0) + 1;
    for (const [t, c] of Object.entries(counts)) if (c > 1 && t !== 'fog') throw new Error(`hex ${id} has ${c} ${t} after ${where}`);
  }
}

const games = Number(process.argv[2] ?? 200);
for (const mode of ['ffa3', 'ffa4', 'teams'] as Mode[]) {
  const wins: Record<string, number> = {};
  let draws = 0, decisions = 0, turns = 0;
  const t0 = performance.now();
  for (let g = 0; g < games; g++) {
    const sim = new Sim(newGame(mode));
    let steps = 0;
    while (!sim.over) {
      const opts = sim.options();
      if (opts.length === 0) throw new Error(`stuck in ${sim.stage.s} (${sim.gs.currentPlayer})`);
      const o = opts[Math.floor(Math.random() * opts.length)];
      const where = `${sim.gs.currentPlayer} ${sim.stage.s} ${JSON.stringify(o)}`;
      sim.apply(o);
      checkTokens(sim, where);
      if (++steps > 20000) throw new Error('runaway game');
    }
    decisions += steps;
    turns += sim.turns;
    if (sim.draw) draws++;
    else for (const w of sim.winners()) wins[w] = (wins[w] ?? 0) + 1;
  }
  const ms = performance.now() - t0;
  console.log(mode, { wins, draws, avgTurns: (turns / games).toFixed(1), decisionsPerSec: Math.round(decisions / (ms / 1000)) });
}
