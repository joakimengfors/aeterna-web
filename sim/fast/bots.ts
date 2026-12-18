// ========================================
// Bots for the fast engine: evaluation, turn planner, MCTS
// ========================================
// Same ideas as sim/ai.ts and sim/planner.ts, written against FastGame.

import { NEI, N_HEX } from './board';
import { FastGame, EARTH, WATER, FIRE, ST, FOREST, FIRE_T, LAKE, MTN, OCEAN, MINION, S_FIRE, S_FOREST, A, type Opt } from './game';

// ---------------- threat sets ("Beware!" hints as reach checks) ----------------

/** Hexes Earth (or the Stone Minion) could capture on Earth's next turn. */
export function earthThreat(g: FastGame): Uint8Array {
  const r = new Uint8Array(42);
  for (const h of g.uprootTargets()) r[h] = 1;
  for (const h of g.landslideTargets()) r[h] = 1;
  const m = g.minionHex();
  if (m) for (const n of NEI[m]) r[n] = 1;
  return r;
}

/**
 * Hexes Water could step onto next turn: start of turn (1 step, or teleport to a Lake/Fog), then Mosey 1.
 * A 1-step start of turn also lets each Fog move 1, then Re-materialize swaps Water onto it,
 * so every hex next to a Fog is in reach too.
 */
export function waterThreat(g: FastGame): Uint8Array {
  const blocked = (h: number) => g.has(h, MTN | OCEAN | MINION);
  const w = g.pos(WATER);
  const first = new Uint8Array(42);
  first[w] = 1;
  let canStep = false;
  for (const n of NEI[w]) if (!blocked(n)) { first[n] = 1; canStep = true; }
  for (let h = 1; h <= N_HEX; h++) if ((g.has(h, LAKE) || g.fog(h) > 0) && !blocked(h)) first[h] = 1;
  const r = new Uint8Array(42);
  for (let h = 1; h <= N_HEX; h++) {
    if (!first[h]) continue;
    r[h] = 1;
    for (const n of NEI[h]) if (!blocked(n)) r[n] = 1;
  }
  if (canStep) for (let h = 1; h <= N_HEX; h++) if (g.fog(h) > 0) for (const n of NEI[h]) if (!blocked(n)) r[n] = 1;
  return r;
}

/**
 * Hexes Fire could step onto next turn: Smoke Dash, Flame Dash, or Firestorm. With the start of turn,
 * Fire can add up to 4 Fire next to Fire and walk along connected Fire, so search paths over Fire tokens
 * plus up to 4 new placements (Fog stops the walk); bonus movement adds one more ring.
 */
export function fireThreat(g: FastGame): Uint8Array {
  const r = new Uint8Array(42);
  for (const h of g.smokeTargets()) r[h] = 1;
  for (const h of g.flameTargets()) r[h] = 1;
  const f = g.pos(FIRE);
  const supply = g.supply(S_FIRE);
  const maxNew = Math.min(1 + g.rules.firestormMax, supply);
  const best = new Int8Array(42).fill(99);
  best[f] = 0;
  const q = [f];
  while (q.length) {
    const h = q.shift()!;
    r[h] = 1;
    if (h !== f && g.fog(h) > 0) continue;
    for (const n of NEI[h]) {
      let cost: number;
      if (g.has(n, FIRE_T)) cost = best[h];
      else if (!g.has(n, MINION | MTN | LAKE | OCEAN)) cost = best[h] + 1;
      else continue;
      if (cost > maxNew || best[n] <= cost) continue;
      best[n] = cost;
      q.push(n);
    }
  }
  if (supply <= g.rules.fireBonusAt) {
    const ring: number[] = [];
    for (let h = 1; h <= N_HEX; h++) if (r[h]) for (const n of NEI[h]) if (g.canFireEnd(n)) ring.push(n);
    for (const n of ring) r[n] = 1;
  }
  return r;
}

function earthExits(g: FastGame): number {
  let n = 0;
  for (const x of NEI[g.pos(EARTH)]) if (g.canEarthEnd(x)) n++;
  return n;
}

/** Earth has 2 Forests and can make a third next turn (Sprout, or ending a move on a Lake). */
function earthForestThreat(g: FastGame): boolean {
  if (g.count(FOREST) < g.rules.forestsToWin - 1 || g.supply(S_FOREST) <= 0) return false;
  if (g.sproutTargets().length > 0) return true;
  for (const h of g.uprootTargets()) if (g.has(h, LAKE)) return true;
  for (const h of g.landslideTargets()) if (g.has(h, LAKE)) return true;
  return false;
}

export interface Weights { attack: number; danger: number; trapRisk: number; forest: number; forestThreat: number; fireToken: number; fireThreat: number; pressure: number; cornered: number }
/** Current evaluation weights (v2: adds pressure = how few safe escape hexes the prey has left). */
export const W: Weights = { attack: 2, danger: 4, trapRisk: 0.8, forest: 0.7, forestThreat: 2, fireToken: 0.2, fireThreat: 1.5, pressure: 1.5, cornered: 1.5 };
/** Earlier version without pressure, kept for head-to-head comparisons. */
export const W_V1: Weights = { ...W, pressure: 0, cornered: 0 };
export const WEIGHTS: Record<string, Weights> = { v1: W_V1, v2: W };

/**
 * Fire tokens Earth can wipe out on its next turn: Landslide destroying a Mountain (which destroys
 * everything next to it, chaining through adjacent Mountains), plus one more if the Stone Minion
 * stands next to Fire (Earth's start of turn). This is the "Mountain bomb" plan: Raise a Mountain
 * next to Fire, then Landslide it.
 */
export function earthFireRemoval(g: FastGame): number {
  let best = 0;
  if (g.marker(EARTH) !== A['landslide'] || (g.cur === EARTH && g.stage === ST.SOT)) {
    for (let m = 1; m <= N_HEX; m++) {
      if (!g.has(m, MTN)) continue;
      // Chain: every Mountain connected through adjacency goes off; count Fire next to any of them
      const boom = new Uint8Array(42), hit = new Uint8Array(42), stack = [m];
      boom[m] = 1;
      let fires = 0;
      while (stack.length) {
        const c = stack.pop()!;
        for (const n of NEI[c]) {
          if (g.has(n, MTN) && !boom[n]) { boom[n] = 1; stack.push(n); }
          else if (g.has(n, FIRE_T) && !hit[n]) { hit[n] = 1; fires++; }
        }
      }
      if (fires > best) best = fires;
    }
  }
  const minion = g.minionHex();
  if (minion && NEI[minion].some(n => g.has(n, FIRE_T))) best += 1;
  return best;
}

/**
 * Estimated chance of winning for each seat in turn order (sums to 1). A threat counts against
 * anyone whose predator moves before they can react: everyone but the player who still has their
 * whole turn ahead of them.
 */
export function evaluate(g: FastGame, w: Weights = W): number[] {
  const me = g.cur;
  const canStillMove = g.stage === ST.SOT || g.stage === ST.ACTION;
  const exposed = (el: number) => !(el === me && canStillMove);
  const sc = [0, 0, 0];
  const eT = earthThreat(g), wT = waterThreat(g), fT = fireThreat(g);

  // Hunter/prey pairs: Earth hunts Water, Water hunts Fire, Fire hunts Earth. A prey that cannot move away
  // before its hunter does is in danger, and the hunter gets the matching attack bonus.
  if (exposed(WATER) && eT[g.pos(WATER)]) { sc[WATER] -= w.danger; sc[EARTH] += w.attack; }
  if (exposed(FIRE) && wT[g.pos(FIRE)]) { sc[FIRE] -= w.danger; sc[WATER] += w.attack; }
  if (exposed(EARTH) && fT[g.pos(EARTH)]) { sc[EARTH] -= w.danger; sc[FIRE] += w.attack; }

  // Pressure: share of the prey's possible destinations that its hunter can reach (a cornered prey loses)
  if (w.pressure > 0) {
    const squeeze = (prey: number, hunter: number, mob: Iterable<number>, threat: Uint8Array, canEnd: (h: number) => boolean) => {
      let total = 0, safe = 0;
      for (const h of mob) { if (!canEnd(h)) continue; total++; if (!threat[h]) safe++; }
      if (total === 0) return;
      const p = 1 - safe / total;
      sc[prey] -= w.pressure * p; sc[hunter] += w.pressure * p;
      if (safe === 0) { sc[prey] -= w.cornered; sc[hunter] += w.cornered; }
    };
    const earthMob = new Set<number>([g.pos(EARTH), ...g.uprootTargets(), ...g.landslideTargets()]);
    const waterMob: number[] = [];
    for (let h = 1; h <= N_HEX; h++) if (wT[h]) waterMob.push(h);
    const fireMob: number[] = [];
    for (let h = 1; h <= N_HEX; h++) if (fT[h]) fireMob.push(h);
    squeeze(WATER, EARTH, waterMob, eT, h => g.canWaterEnter(h));
    squeeze(FIRE, WATER, fireMob, wT, h => g.canFireEnd(h));
    squeeze(EARTH, FIRE, earthMob, fT, h => g.canEarthEnd(h));
  }

  if (earthExits(g) <= 1) sc[EARTH] -= w.trapRisk;
  sc[EARTH] += g.count(FOREST) * w.forest + (earthForestThreat(g) ? w.forestThreat : 0);
  // Fire's token race, discounting tokens Earth is set up to destroy (Landslide "Mountain bomb", Stone Minion).
  // A bomb set up now still pays off later; it only stops Fire's next-turn win if Earth moves first.
  const earthStillToAct = g.cur === EARTH ? canStillMove : true;
  const removable = earthStillToAct ? earthFireRemoval(g) : 0;
  const earthBeforeFire = g.cur === EARTH && canStillMove;
  sc[FIRE] += (g.count(FIRE_T) - removable) * w.fireToken
    + (g.supply(S_FIRE) + (earthBeforeFire ? removable : 0) <= 1 + g.rules.firestormMax ? w.fireThreat : 0);
  const e = g.order.map(el => Math.exp(sc[el]));
  const sum = e[0] + e[1] + e[2];
  return e.map(x => x / sum);
}

export function terminalValue(g: FastGame): number[] {
  if (g.draw) return g.order.map(() => 1 / g.order.length);
  return g.order.map(el => (el === g.winner ? 1 : 0));
}

// ---------------- position hashing ----------------

/** 53-bit hash of the whole state array (for transposition sets). */
export function hashState(g: FastGame): number {
  const s = g.s;
  let a = 0x811c9dc5 | 0, b = 0x01000193 | 0;
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s[i], 0x01000193);
    b = Math.imul(b ^ s[i], 0x5bd1e995) ^ (b >>> 15);
  }
  return (a >>> 0) * 2097152 + ((b >>> 0) & 0x1fffff);
}

// ---------------- turn planner ----------------

const MAX_NODES = 20000;

interface End { g: FastGame; path: Opt[]; v: number }

/** Greedy choice for the deciding player (used for forced moves made by someone else). */
export function greedy(g: FastGame, w: Weights = W): Opt {
  const who = g.order.indexOf(g.decider);
  let best: Opt | null = null, bestV = -1;
  for (const o of g.options()) {
    const c = g.clone(); c.apply(o);
    const v = c.over ? (c.winner === g.decider ? 1 : 0) : evaluate(c, w)[who];
    if (v > bestV) { bestV = v; best = o; }
  }
  return best!;
}

export function endStates(root: FastGame, w: Weights = W): End[] {
  const me = root.cur, startTurns = root.turns;
  const seen = new Set<number>();
  const out: End[] = [];
  const dfs = (g: FastGame, path: Opt[]) => {
    if (g.over || g.turns !== startTurns) { out.push({ g, path, v: 0 }); return; }
    if (seen.size >= MAX_NODES) return;
    const k = hashState(g);
    if (seen.has(k)) return;
    seen.add(k);
    if (g.decider !== me) { const o = greedy(g, w); const c = g.clone(); c.apply(o); dfs(c, [...path, o]); return; }
    for (const o of g.options()) { const c = g.clone(); c.apply(o); dfs(c, [...path, o]); }
  };
  dfs(root, []);
  return out;
}

/** Could `el` win during their next turn from this position? Exact search, early exit. */
export function canWinNextTurn(state: FastGame, el: number): boolean {
  const g = state.clone();
  if (g.cur !== el || g.stage !== ST.SOT) g.skipTo(el);
  if (g.over) return g.winner === el;
  const startTurns = g.turns;
  const seen = new Set<number>();
  const dfs = (x: FastGame): boolean => {
    if (x.over) return x.winner === el;
    if (x.turns !== startTurns) return false;
    if (seen.size >= MAX_NODES) return false;
    const k = hashState(x);
    if (seen.has(k)) return false;
    seen.add(k);
    for (const o of x.options()) { const c = x.clone(); c.apply(o); if (dfs(c)) return true; }
    return false;
  };
  return dfs(g);
}

export interface PlannerConfig { maxChecks: number; jitter: number }

/**
 * Plan the whole turn:
 *  1. win now if possible;
 *  2. otherwise prefer end positions where no opponent can win on their next turn (this is how bots
 *     block each other, including stopping a third player's Forest or Fire-token win);
 *  3. if every position lets someone win, pick the one that lets the fewest opponents win;
 *  4. break ties with the evaluation (own progress, attacks on the prey, danger from the hunter).
 * Candidates are checked best-first by evaluation, up to `maxChecks` exact checks.
 */
/** Diagnostics from the last planTurn call: opponents still able to win next turn, candidates, checks used. */
export const lastPlan = { threats: 0, candidates: 0, checks: 0 };

export function planTurn(root: FastGame, cfg: PlannerConfig = { maxChecks: 1000, jitter: 0.02 }, w: Weights = W): Opt[] {
  const me = root.cur, meIdx = root.order.indexOf(me);
  const ends = endStates(root, w);
  for (const e of ends) if (e.g.over && e.g.winner === me) return e.path;
  const scored = ends.filter(e => !e.g.over || e.g.draw);
  if (scored.length === 0) return ends[0].path; // every line loses
  for (const e of scored) e.v = (e.g.over ? 0.5 : evaluate(e.g, w)[meIdx]) + Math.random() * cfg.jitter;
  scored.sort((a, b) => b.v - a.v);
  // Opponents in the order they move next. Only I can stop the first one; later ones can also be
  // stopped by the players in between, so their threats count less (they break ties).
  const n = root.order.length, i0 = root.order.indexOf(me);
  const opps = Array.from({ length: n - 1 }, (_, k) => root.order[(i0 + 1 + k) % n]);
  const weight = (k: number) => 1 << (opps.length - 1 - k); // next opponent outweighs all later ones

  let best: End | null = null, bestCost = Infinity, checks = 0;
  for (const e of scored) {
    if (e.g.over) { if (bestCost > 0) { best = e; bestCost = 0; } continue; }
    if (checks >= cfg.maxChecks) break;
    let cost = 0;
    for (let k = 0; k < opps.length && cost < bestCost; k++) {
      checks++;
      if (canWinNextTurn(e.g, opps[k])) cost += weight(k);
    }
    if (cost < bestCost) { best = e; bestCost = cost; }
    if (bestCost === 0) break; // best-evaluated fully safe position (list is sorted)
  }
  lastPlan.threats = best ? bestCost : -1; lastPlan.candidates = scored.length; lastPlan.checks = checks;
  return (best ?? scored[0]).path;
}

// ---------------- MCTS (decision level, multiplayer UCT) ----------------

class Node {
  n = 0;
  w: number[];
  kids: (Node | undefined)[];
  untried: number[];
  term: number[] | null = null;
  constructor(public opts: Opt[], public player: number, nPlayers: number) {
    this.w = new Array(nPlayers).fill(0);
    this.kids = new Array(opts.length);
    this.untried = opts.map((_, i) => i);
    for (let i = this.untried.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.untried[i], this.untried[j]] = [this.untried[j], this.untried[i]];
    }
  }
}

function makeNode(g: FastGame): Node {
  if (g.over) { const n = new Node([], -1, g.order.length); n.term = terminalValue(g); return n; }
  return new Node(g.options(), g.order.indexOf(g.decider), g.order.length);
}

export function chooseMcts(root: FastGame, iterations: number, c = 0.7, w: Weights = W): Opt {
  const opts = root.options();
  if (opts.length === 1) return opts[0];
  const rootNode = makeNode(root);
  for (let it = 0; it < iterations; it++) {
    const g = root.clone();
    let node = rootNode;
    const path: Node[] = [node];
    let value: number[];
    while (true) {
      if (node.term) { value = node.term; break; }
      if (node.untried.length > 0) {
        const i = node.untried.pop()!;
        g.apply(node.opts[i]);
        const child = makeNode(g);
        node.kids[i] = child;
        path.push(child);
        value = child.term ?? evaluate(g, w);
        break;
      }
      const logN = Math.log(node.n);
      let best = 0, bestScore = -Infinity;
      for (let i = 0; i < node.kids.length; i++) {
        const k = node.kids[i]!;
        const sc = k.w[node.player] / k.n + c * Math.sqrt(logN / k.n);
        if (sc > bestScore) { bestScore = sc; best = i; }
      }
      g.apply(node.opts[best]);
      node = node.kids[best]!;
      path.push(node);
    }
    for (const p of path) { p.n++; for (let k = 0; k < p.w.length; k++) p.w[k] += value[k]; }
  }
  let best = 0, bestN = -1;
  for (let i = 0; i < opts.length; i++) {
    const k = rootNode.kids[i];
    if (k?.term && k.term[rootNode.player] > 0.5) return opts[i];
    const n = k ? k.n : 0;
    if (n > bestN) { bestN = n; best = i; }
  }
  return opts[best];
}

export function chooseRandom(g: FastGame): Opt {
  const o = g.options();
  return o[Math.floor(Math.random() * o.length)];
}

export const sameOpt = (a: Opt, b: Opt) => a.k === b.k && a.h === b.h && a.n === b.n && a.id === b.id;

// ---------------- two-turn planner ----------------

/**
 * Planner2: like planTurn, but looks one opponent turn further. The best `width` safe end positions
 * (by evaluation, after the same blocking checks) are each answered by the next opponent's best reply
 * (their own immediate win, else their best end position by evaluation); we keep the candidate whose
 * worst case after that reply is best for us.
 */
export function planTurn2(root: FastGame, width = 8, w: Weights = W): Opt[] {
  const me = root.cur, meIdx = root.order.indexOf(me);
  const ends = endStates(root, w);
  for (const e of ends) if (e.g.over && e.g.winner === me) return e.path;
  const scored = ends.filter(e => !e.g.over || e.g.draw);
  if (scored.length === 0) return ends[0].path;
  for (const e of scored) e.v = (e.g.over ? 0.5 : evaluate(e.g, w)[meIdx]) + Math.random() * 0.01;
  scored.sort((a, b) => b.v - a.v);

  const n = root.order.length, i0 = root.order.indexOf(me);
  const opps = Array.from({ length: n - 1 }, (_, k) => root.order[(i0 + 1 + k) % n]);
  const weight = (k: number) => 1 << (opps.length - 1 - k);

  // Collect the safest candidates (lowest blocking cost), best evaluation first
  const cands: { e: End; cost: number }[] = [];
  let bestCost = Infinity, checks = 0;
  for (const e of scored) {
    if (checks >= 1000 || cands.length >= width * 3) break;
    let cost = 0;
    if (!e.g.over) for (let k = 0; k < opps.length && cost <= bestCost; k++) { checks++; if (canWinNextTurn(e.g, opps[k])) cost += weight(k); }
    if (cost < bestCost) { bestCost = cost; cands.length = 0; }
    if (cost === bestCost) cands.push({ e, cost });
    if (bestCost === 0 && cands.length >= width) break;
  }
  if (cands.length === 0) return scored[0].path;
  if (cands.length === 1) return cands[0].e.path;

  // Look one turn further: the next opponent replies as well as they can
  let best = cands[0].e, bestV = -Infinity;
  for (const { e } of cands.slice(0, width)) {
    if (e.g.over) continue;
    const opp = e.g.decider === e.g.cur ? e.g.cur : e.g.cur; // next to move
    const oppIdx = root.order.indexOf(opp);
    const replies = endStates(e.g, w);
    let worst = 1;
    const oppWin = replies.some(r => r.g.over && r.g.winner === opp);
    if (oppWin) worst = 0;
    else {
      let bestReplyV = -1, myV = 0;
      for (const r of replies) {
        if (r.g.over) continue;
        const v = evaluate(r.g, w);
        if (v[oppIdx] > bestReplyV) { bestReplyV = v[oppIdx]; myV = v[meIdx]; }
      }
      worst = myV;
    }
    if (worst > bestV) { bestV = worst; best = e; }
  }
  return best.path;
}
