// ========================================
// Balance report generator
// ========================================
// Reads every game in sim/results/all.jsonl (one JSON line per game, written by sim/run.ts),
// groups games by setup (bot, evaluation, rule variant, label), and writes a self-contained
// HTML page: sim/report/aeterna-balance.html. Narrative text comes from sim/report/notes.json.
// Usage: bun sim/report.ts

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';

type Game = {
  mode: string; bot: string; seatBots?: string; eval?: string; seatEval?: string; rules?: string; label?: string;
  iters: number; winner: string | null; draw: boolean; reason: string; rounds: number; sec: number;
};

const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : []);
// history.jsonl: earlier runs (before later bot improvements), labelled by step
const lines = [...read('sim/results/history.jsonl'), ...read('sim/results/all.jsonl')];
const games: Game[] = lines.map(l => JSON.parse(l));
const notes = existsSync('sim/report/notes.json') ? JSON.parse(readFileSync('sim/report/notes.json', 'utf8')) : {};

const botName = (b: string, iters: number) => (b === 'mcts' ? `MCTS ${iters / 1000}k` : 'Planner');
function setupOf(g: Game): string {
  if (g.label) return g.label;
  const parts = [botName(g.bot, g.iters)];
  if (g.seatBots) parts.push(g.seatBots.split(',').map(x => x.replace('=', ': ').replace('mcts', `MCTS ${g.iters / 1000}k`).replace('planner', 'Planner')).join(', '));
  if (g.eval && g.eval !== 'v2') parts.push(`eval ${g.eval}`);
  if (g.seatEval) parts.push(`eval ${g.seatEval}`);
  if (g.rules) parts.push(`rules: ${g.rules}`);
  return parts.join(' · ');
}

const groups = new Map<string, Game[]>();
for (const g of games) {
  if (g.mode !== 'ffa3') continue;
  const k = setupOf(g);
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k)!.push(g);
}

const EL = ['earth', 'water', 'fire'];
function summary(gs: Game[]) {
  const n = gs.length;
  const wins: Record<string, number> = { earth: 0, water: 0, fire: 0, draw: 0 };
  const reasons: Record<string, number> = {};
  for (const g of gs) {
    const w = g.draw ? 'draw' : g.winner!;
    wins[w] = (wins[w] ?? 0) + 1;
    const r = g.draw ? 'draw' : `${g.winner}: ${g.reason}`;
    reasons[r] = (reasons[r] ?? 0) + 1;
  }
  const share = (k: string) => {
    const p = wins[k] / n;
    return { k, wins: wins[k], p, ci: 1.96 * Math.sqrt((p * (1 - p)) / n) };
  };
  const rounds = gs.map(g => g.rounds).sort((a, b) => a - b);
  const hist: Record<number, number> = {};
  for (const r of rounds) hist[r] = (hist[r] ?? 0) + 1;
  return {
    n, shares: [...EL, 'draw'].map(share), reasons: Object.entries(reasons).sort((a, b) => b[1] - a[1]),
    medianRounds: rounds[Math.floor(n / 2)], meanRounds: rounds.reduce((a, b) => a + b, 0) / n, hist,
    secPerGame: gs.reduce((a, g) => a + g.sec, 0) / n,
  };
}

const data = [...groups.entries()].map(([setup, gs]) => ({ setup, ...summary(gs) }));
const payload = { generated: new Date().toISOString(), totalGames: games.length, data, notes };

mkdirSync('sim/report', { recursive: true });
const html = readFileSync('sim/report/template.html', 'utf8').replace('/*__DATA__*/null', JSON.stringify(payload));
writeFileSync('sim/report/aeterna-balance.html', html);
console.log(`Wrote sim/report/aeterna-balance.html (${games.length} games, ${data.length} setups)`);
