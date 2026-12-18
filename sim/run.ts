// Runs many games in parallel worker processes and summarises the results.
// Usage: bun sim/run.ts --bot mcts|planner --games 200 [--iters 3000] --modes ffa3,ffa4,teams [--workers 26] [--seats all]
import { appendFileSync, mkdirSync, writeFileSync } from 'fs';

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
};
const games = Number(arg('games', '100'));
const iters = Number(arg('iters', '3000'));
const modes = arg('modes', 'ffa3,ffa4,teams').split(',');
const workers = Number(arg('workers', String(Math.max(1, Math.min(12, navigator.hardwareConcurrency - 2)))));
const seats = arg('seats', 'all');
const bot = arg('bot', 'mcts');

mkdirSync('sim/results', { recursive: true });
const live = `sim/results/live-${bot}${process.env.SEATBOTS ? '-' + process.env.SEATBOTS.replace(/[=,]/g, '_') : ''}.jsonl`;
writeFileSync(live, '');
const results: any[] = [];
const t0 = performance.now();

for (const mode of modes) {
  const per = Math.ceil(games / workers);
  const jobs: Promise<void>[] = [];
  let done = 0;
  for (let w = 0; w < workers && w * per < games; w++) {
    const n = Math.min(per, games - w * per);
    // The fast engine covers 3-player so far; other modes run on the real game logic
    const engine = arg('engine', mode === 'ffa3' ? 'fast' : 'real');
    const script = engine === 'fast' ? 'sim/fast/worker.ts' : 'sim/worker.ts';
    const proc = Bun.spawn(['bun', '--smol', script, mode, String(iters), String(n), seats], { stdout: 'pipe', stderr: 'inherit', env: { ...process.env, BOT: bot } });
    jobs.push((async () => {
      let buf = '';
      for await (const chunk of proc.stdout as any) {
        buf += new TextDecoder().decode(chunk);
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          results.push(JSON.parse(line));
          appendFileSync(live, line + '\n');
          appendFileSync('sim/results/all.jsonl', line + '\n');
          done++;
          if (done % 10 === 0 || done === games) process.stderr.write(`\r${mode}: ${done}/${games} games (${((performance.now() - t0) / 1000).toFixed(0)}s)   `);
        }
      }
      await proc.exited;
    })());
  }
  await Promise.all(jobs);
  process.stderr.write('\n');
}

mkdirSync('sim/results', { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const file = `sim/results/${stamp}-${bot}${process.env.SEATBOTS ? '-' + process.env.SEATBOTS.replace(/[=,]/g, '_') : ''}${bot === 'mcts' ? '-' + iters : ''}-${seats}.json`;
writeFileSync(file, JSON.stringify(results, null, 1));

// ---- summary ----
const ci = (k: number, n: number) => {
  const p = k / n, half = 1.96 * Math.sqrt((p * (1 - p)) / n);
  return `${(p * 100).toFixed(1)}% ±${(half * 100).toFixed(1)}`;
};
for (const mode of modes) {
  const rs = results.filter(r => r.mode === mode);
  const n = rs.length;
  console.log(`\n=== ${mode} — ${n} games, bot: ${bot}${process.env.SEATBOTS ? ' + ' + process.env.SEATBOTS : ''}${bot === 'mcts' ? ` (${iters} iterations/decision)` : ''}, seats: ${seats} ===`);
  const sides: Record<string, number> = {};
  for (const r of rs) {
    const key = r.draw ? 'draw' : mode === 'teams' ? (['earth', 'water'].includes(r.winner) ? 'Water + Earth' : 'Fire + Air') : r.winner;
    sides[key] = (sides[key] ?? 0) + 1;
  }
  for (const [k, v] of Object.entries(sides).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(14)} ${String(v).padStart(4)}  ${ci(v, n)}`);
  const reasons: Record<string, number> = {};
  for (const r of rs) {
    const key = `${r.draw ? '' : (mode === 'teams' ? (['earth', 'water'].includes(r.winner) ? 'W+E' : 'F+A') : r.winner) + ': '}${r.reason}`;
    reasons[key] = (reasons[key] ?? 0) + 1;
  }
  console.log('  how:');
  for (const [k, v] of Object.entries(reasons).sort((a, b) => b[1] - a[1])) console.log(`    ${k.padEnd(36)} ${v}`);
  const rounds = rs.map(r => r.rounds).sort((a, b) => a - b);
  console.log(`  rounds: median ${rounds[Math.floor(n / 2)]}, mean ${(rounds.reduce((a, b) => a + b, 0) / n).toFixed(1)}, min ${rounds[0]}, max ${rounds[n - 1]}`);
}
console.log(`\nSaved ${file}  (${((performance.now() - t0) / 1000).toFixed(0)}s)`);
