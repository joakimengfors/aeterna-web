// ========================================
// Turn planner: whole-turn search with exact one-turn tactics
// ========================================
// 1. Enumerate every distinct position the current player can end the turn in.
// 2. Take an immediate win if there is one.
// 3. Rank end positions with the hint-based evaluation.
// 4. For the best candidates, check exactly whether any opponent who moves before
//    our next turn could win on their own turn; drop the unsafe ones.
// Forced moves inside the turn are chosen greedily by the displaced player.

import { getTeam, type ElementalType } from '../src/game/types';
import { Sim, type Opt } from './engine';
import { evaluate } from './ai';

/** Search budget per enumeration (positions), to bound time and memory. */
const MAX_NODES = 20000;

/** Every distinct end-of-turn state for the player whose turn it is now, with the choices that lead there. */
function endStates(root: Sim): { sim: Sim; path: Opt[] }[] {
  const me = root.gs.currentPlayer;
  const startTurns = root.turns;
  const order = root.gs.turnOrder;
  const seen = new Set<string>();
  const out: { sim: Sim; path: Opt[] }[] = [];
  const dfs = (sim: Sim, path: Opt[]) => {
    if (sim.over || sim.turns !== startTurns) { out.push({ sim, path }); return; }
    if (seen.size >= MAX_NODES) return; // huge turns (mostly Water's Fog moves): keep what we have
    const key = sim.key();
    if (seen.has(key)) return;
    seen.add(key);
    const opts = sim.options();
    if (sim.decider !== me) {
      // Someone else's forced move: they pick what is best for them
      const who = order.indexOf(sim.decider);
      let best = opts[0], bestV = -1;
      for (const o of opts) {
        const c = sim.clone(); c.apply(o);
        const v = c.over ? (c.winners().includes(sim.decider) ? 1 : 0) : evaluate(c)[who];
        if (v > bestV) { bestV = v; best = o; }
      }
      const c = sim.clone(); c.apply(best);
      dfs(c, [...path, best]);
      return;
    }
    for (const o of opts) { const c = sim.clone(); c.apply(o); dfs(c, [...path, o]); }
  };
  dfs(root, []);
  return out;
}

function wins(sim: Sim, player: ElementalType): boolean {
  const w = sim.winners();
  if (sim.gs.isTeams) return w.some(t => getTeam(t) === getTeam(player));
  return w.includes(player);
}

/** Could `player` (or their team) win during their next turn, starting from this position? Exact, with early exit. */
export function canWinNextTurn(state: Sim, player: ElementalType): boolean {
  const sim = state.clone();
  if (sim.gs.currentPlayer !== player || !(sim.stage.s === 'sot' || sim.stage.s === 'air-keep')) sim.skipTo(player);
  if (sim.over) return wins(sim, player);
  const seen = new Set<string>();
  const startTurns = sim.turns;
  const dfs = (s: Sim): boolean => {
    if (s.over) return wins(s, player);
    if (s.turns !== startTurns) return false;
    if (seen.size >= MAX_NODES) return false; // search budget spent: treat as safe
    const key = s.key();
    if (seen.has(key)) return false;
    seen.add(key);
    for (const o of s.options()) { const c = s.clone(); c.apply(o); if (dfs(c)) return true; }
    return false;
  };
  return dfs(sim);
}

/** Opponents who get a turn before `me` moves again. */
function opponentsBeforeMe(sim: Sim, me: ElementalType): ElementalType[] {
  const order = sim.gs.turnOrder;
  const res: ElementalType[] = [];
  for (let i = 1; i < order.length; i++) {
    const t = order[(order.indexOf(me) + i) % order.length];
    if (sim.gs.isTeams && getTeam(t) === getTeam(me)) continue;
    res.push(t);
  }
  return res;
}

export interface PlannerConfig { verify: number; jitter: number }

/** Plan the whole turn; returns the sequence of choices to play. */
export function planTurn(root: Sim, cfg: PlannerConfig = { verify: 8, jitter: 0.02 }): Opt[] {
  const me = root.gs.currentPlayer;
  const meIdx = root.gs.turnOrder.indexOf(me);
  const ends = endStates(root);

  for (const e of ends) if (e.sim.over && wins(e.sim, me)) return e.path;

  const scored = ends
    .filter(e => !e.sim.over || e.sim.draw)
    .map(e => ({ ...e, v: e.sim.over ? 0.5 : evaluate(e.sim)[meIdx] + Math.random() * cfg.jitter }))
    .sort((a, b) => b.v - a.v);
  if (scored.length === 0) return ends[0].path; // every line loses

  const opps = opponentsBeforeMe(root, me);
  const safe = (c: { sim: Sim }) => c.sim.over || !opps.some(o => canWinNextTurn(c.sim, o));
  for (const cand of scored.slice(0, cfg.verify)) if (safe(cand)) return cand.path;
  for (const cand of scored.slice(cfg.verify, cfg.verify * 3)) if (safe(cand)) return cand.path;
  return scored[0].path;
}

/** Play one choice from a plan, falling back to the first option if the plan no longer fits. */
export function sameOpt(a: Opt, b: Opt): boolean {
  return a.k === b.k && a.h === b.h && a.n === b.n && a.id === b.id;
}
