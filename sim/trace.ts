// Print one game decision by decision. Usage: bun sim/trace.ts <mode> <iterations>
import { Sim, newGame, type Mode } from './engine';
import { chooseMcts } from './ai';
const mode = (process.argv[2] ?? 'ffa3') as Mode, iters = Number(process.argv[3] ?? 2000);
const sim = new Sim(newGame(mode));
let line = '';
let turn = -1;
while (!sim.over) {
  if (sim.turns !== turn) {
    if (line) console.log(line);
    turn = sim.turns;
    const g = sim.gs;
    const pos = g.turnOrder.filter(t => t !== 'aeterna').map(t => `${t[0].toUpperCase()}${t === 'air' ? g.airHexes.join('/') : g.getPlayer(t).hexId}`).join(' ');
    line = `T${turn} ${g.currentPlayer.padEnd(7)} [${pos} M${g.getStoneMinionHex()} fire:${g.countTokensOnBoard('fire')} lake:${g.countTokensOnBoard('lake')} forest:${g.countTokensOnBoard('forest')} mtn:${g.countTokensOnBoard('mountain')}]`;
  }
  const st = sim.stage.s, who = sim.decider;
  const o = chooseMcts(sim, { iterations: iters, c: 0.7 });
  line += `  ${st}:${o.id ?? o.k}${o.h !== undefined ? '@' + o.h : ''}${o.n !== undefined ? '#' + o.n : ''}${who !== sim.gs.currentPlayer ? `(${who})` : ''}`;
  sim.apply(o);
}
console.log(line);
console.log('WINNER', sim.gs.winner, 'draw', sim.draw, 'turns', sim.turns);
