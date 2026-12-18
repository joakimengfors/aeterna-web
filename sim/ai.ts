// ========================================
// MCTS player with a hint-based evaluation
// ========================================
// Multiplayer UCT (max^n): every tree node belongs to the elemental who decides
// there, and backs up a value per player. Leaves are scored by `evaluate`, which
// encodes the player-aid hints ("don't end your turn within range of ...")
// as reach checks, plus progress towards the token-based win conditions.

import { getNeighbors, getReachableHexes } from '../src/game/HexGrid';
import { getTeam, type ElementalType, type HexId } from '../src/game/types';
import { Sim, type Opt } from './engine';

// ---------------- evaluation ----------------

/** Hexes Earth (or the Stone Minion, via Earth's start of turn) could capture on Earth's next turn. */
function earthThreat(sim: Sim): Set<HexId> {
  const ex = sim.ex as any, gs = sim.gs;
  const reach = new Set<HexId>([...ex.getUprootTargets(), ...ex.getLandslideMoveTargets()]);
  // With Aeterna in the game a Forest can appear before Earth moves (Bark and Bough): assume Uproot 4
  if (gs.is4Player && gs.countTokensOnBoard('forest') === 0) {
    const earth = gs.getPlayer('earth').hexId;
    for (const h of getReachableHexes(earth, 4, (x: HexId) => ex.canEarthEnter(x), (x: HexId) => ex.canEarthPassThrough(x))) {
      if (ex.canEarthEnd(h)) reach.add(h);
    }
  }
  const minion = sim.gs.getStoneMinionHex();
  if (minion !== null) {
    // Minion steps 1 (start of turn); Earth's own move is covered above
    for (const n of getNeighbors(minion)) reach.add(n);
  }
  return reach;
}

/**
 * Hexes Water could step onto next turn: start of turn (1 step, or teleport to a Lake/Fog), then Mosey 1.
 * A 1-step start of turn also lets each Fog move 1, and Re-materialize then swaps Water onto a Fog:
 * so every hex next to a Fog is in reach too ("don't end next to the Fog").
 */
function waterThreat(sim: Sim): Set<HexId> {
  const gs = sim.gs;
  const w = gs.getPlayer('water').hexId;
  const blocked = (h: HexId) => gs.hasToken(h, 'mountain') || gs.hasToken(h, 'ocean') || gs.getHex(h).stoneMinion;
  const first = new Set<HexId>([w]);
  for (const n of getNeighbors(w)) if (!blocked(n)) first.add(n);
  const canStep = first.size > 1;
  for (const [id, hex] of gs.board) if ((hex.tokens.includes('lake') || hex.tokens.includes('fog')) && !blocked(id)) first.add(id);
  const reach = new Set<HexId>(first);
  for (const h of first) for (const n of getNeighbors(h)) if (!blocked(n)) reach.add(n);
  if (canStep) {
    for (const [id, hex] of gs.board) {
      if (!hex.tokens.includes('fog')) continue;
      for (const n of getNeighbors(id)) if (!blocked(n)) reach.add(n);
    }
  }
  return reach;
}

/**
 * Hexes Fire could step onto next turn: Smoke Dash, Flame Dash, or Firestorm. Firestorm (with the start
 * of turn) can add up to 4 Fire next to existing Fire and then walk along connected Fire, so search paths
 * from Fire's hex over Fire tokens and up to 4 new Fire placements (Fog stops the walk).
 */
function fireThreat(sim: Sim): Set<HexId> {
  const gs = sim.gs, ex = sim.ex as any;
  const reach = new Set<HexId>([...ex.getSmokeDashTargets(), ...ex.getFlameDashTargets()]);
  const fire = gs.getPlayer('fire').hexId;
  const bonus = (gs.getPlayer('fire').supplies.fire ?? 0) <= 4;
  const supply = gs.getPlayer('fire').supplies.fire ?? 0;
  const placeable = (h: HexId) => {
    const hex = gs.getHex(h);
    if (hex.stoneMinion || hex.tokens.includes('mountain') || hex.tokens.includes('lake') || hex.tokens.includes('ocean')) return false;
    return true; // empty, Forest, Fog or an Elemental's hex
  };
  const maxNew = Math.min(4, supply);
  // BFS over (hex, placements used)
  const best = new Map<HexId, number>([[fire, 0]]);
  const queue: HexId[] = [fire];
  while (queue.length) {
    const h = queue.shift()!;
    const used = best.get(h)!;
    reach.add(h);
    if (h !== fire && gs.hasToken(h, 'fog')) continue;
    for (const n of getNeighbors(h)) {
      let cost: number;
      if (gs.hasToken(n, 'fire')) cost = used;
      else if (placeable(n)) cost = used + 1;
      else continue;
      if (cost > maxNew) continue;
      if ((best.get(n) ?? Infinity) <= cost) continue;
      best.set(n, cost);
      queue.push(n);
    }
  }
  if (bonus) for (const h of [...reach]) for (const n of getNeighbors(h)) if (ex.canFireEnd(n)) reach.add(n);
  return reach;
}

/** Earth has 2 Forests and can make a third next turn (Sprout, or ending a move on a Lake). */
function earthForestThreat(sim: Sim): boolean {
  const gs = sim.gs, ex = sim.ex as any;
  if (gs.countTokensOnBoard('forest') < 2 || (gs.getPlayer('earth').supplies.forest ?? 0) <= 0) return false;
  if (ex.getSproutTargets().length > 0) return true;
  for (const h of [...ex.getUprootTargets(), ...ex.getLandslideMoveTargets()]) if (gs.hasToken(h, 'lake')) return true;
  return false;
}

/** Fire can place its last tokens next turn (start of turn + Firestorm/Firewall: up to 4). */
function fireTokenThreat(sim: Sim): boolean {
  return (sim.gs.getPlayer('fire').supplies.fire ?? 0) <= 4;
}

/** Earth's legal exits; with few exits, Fire can trap it by placing Fire on its hex. */
function earthExits(sim: Sim): number {
  const ex = sim.ex as any;
  return getNeighbors(sim.gs.getPlayer('earth').hexId).filter((n: HexId) => ex.canEarthEnd(n)).length;
}

/**
 * Estimated chance of winning for each elemental (indexed like gs.turnOrder), summing to 1.
 * Threats count against anyone whose predator moves before they can react: everyone except
 * the player whose turn it is and who has not yet committed an action.
 */
export function evaluate(sim: Sim): number[] {
  const gs = sim.gs;
  const order = gs.turnOrder;
  const me = gs.currentPlayer;
  const canStillMove = sim.stage.s === 'sot' || sim.stage.s === 'action' || sim.stage.s === 'air-keep';
  const exposed = (t: ElementalType) => !(t === me && canStillMove);
  const score: Record<string, number> = {};
  for (const t of order) score[t] = 0;

  const earth = gs.getPlayer('earth').hexId, water = gs.getPlayer('water').hexId, fire = gs.getPlayer('fire').hexId;
  const fireOnBoard = gs.countTokensOnBoard('fire');

  if (gs.isTeams) {
    // Fire is hunted by Water, Earth and the Stone Minion; Earth by Fire (capture or trap)
    const hunters = new Set<HexId>([...waterThreat(sim), ...earthThreat(sim)]);
    if (exposed('fire') && hunters.has(fire)) score.fire -= 4;
    if (exposed('earth') && fireThreat(sim).has(earth)) score.earth -= 4;
    if (earthExits(sim) <= 1) score.earth -= 0.8;
    score.fire += fireOnBoard * 0.2 + (fireTokenThreat(sim) ? 1.5 : 0);
    // Side values
    const tide = score.earth + score.water, ember = score.fire + score.air;
    const pt = 1 / (1 + Math.exp(ember - tide));
    return order.map(t => (getTeam(t) === 'tide' ? pt : 1 - pt) / 2);
  }

  // Free-for-all: Earth hunts Water, Water hunts Fire, Fire hunts Earth
  if (exposed('water') && earthThreat(sim).has(water)) score.water -= 4;
  if (exposed('fire') && waterThreat(sim).has(fire)) score.fire -= 4;
  if (exposed('earth') && fireThreat(sim).has(earth)) score.earth -= 4;
  if (earthExits(sim) <= 1) score.earth -= 0.8;
  score.earth += gs.countTokensOnBoard('forest') * 0.7 + (earthForestThreat(sim) ? 2 : 0);
  score.fire += fireOnBoard * 0.15 + (fireTokenThreat(sim) ? 1.5 : 0);
  if (gs.is4Player) {
    const p = [gs.getElementalPower('earth'), gs.getElementalPower('water'), gs.getElementalPower('fire')];
    score.aeterna = 1.2 - 0.5 * (Math.max(...p) - Math.min(...p));
  }
  const exps = order.map(t => Math.exp(score[t]));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map(e => e / sum);
}

/** Final result: 1 for each winner (shared by a team), split evenly on a draw. */
export function terminalValue(sim: Sim): number[] {
  const order = sim.gs.turnOrder;
  if (sim.draw) return order.map(() => 1 / order.length);
  const winners = sim.winners();
  return order.map(t => (winners.includes(t) ? 1 / winners.length : 0));
}

// ---------------- MCTS ----------------

class Node {
  n = 0;
  w: number[];
  kids: (Node | undefined)[];
  untried: number[];
  /** Set when the game is over at this node: the exact result. */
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

export interface MctsConfig { iterations: number; c: number }

function makeNode(sim: Sim): Node {
  const nPlayers = sim.gs.turnOrder.length;
  if (sim.over) {
    const node = new Node([], -1, nPlayers);
    node.term = terminalValue(sim);
    return node;
  }
  return new Node(sim.options(), sim.gs.turnOrder.indexOf(sim.decider), nPlayers);
}

export function chooseMcts(root: Sim, cfg: MctsConfig): Opt {
  const opts = root.options();
  if (opts.length === 1) return opts[0];
  const rootNode = makeNode(root);

  for (let it = 0; it < cfg.iterations; it++) {
    const sim = root.clone();
    let node = rootNode;
    const path: Node[] = [node];
    let value: number[];

    while (true) {
      if (node.term) { value = node.term; break; }
      if (node.untried.length > 0) {
        const i = node.untried.pop()!;
        sim.apply(node.opts[i]);
        const child = makeNode(sim);
        node.kids[i] = child;
        path.push(child);
        value = child.term ?? evaluate(sim);
        break;
      }
      // UCT on the value of the player deciding here
      const logN = Math.log(node.n);
      let best = 0, bestScore = -Infinity;
      for (let i = 0; i < node.kids.length; i++) {
        const k = node.kids[i]!;
        const sc = k.w[node.player] / k.n + cfg.c * Math.sqrt(logN / k.n);
        if (sc > bestScore) { bestScore = sc; best = i; }
      }
      sim.apply(node.opts[best]);
      node = node.kids[best]!;
      path.push(node);
    }

    for (const p of path) {
      p.n++;
      for (let k = 0; k < p.w.length; k++) p.w[k] += value[k];
    }
  }

  let best = 0, bestN = -1;
  for (let i = 0; i < opts.length; i++) {
    const k = rootNode.kids[i];
    // An immediate win always beats a well-visited move
    if (k?.term && k.term[rootNode.player] > 0.5) return opts[i];
    const n = k ? k.n : 0;
    if (n > bestN) { bestN = n; best = i; }
  }
  return opts[best];
}

export function chooseRandom(sim: Sim): Opt {
  const opts = sim.options();
  return opts[Math.floor(Math.random() * opts.length)];
}
