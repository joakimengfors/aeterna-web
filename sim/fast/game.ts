// ========================================
// Fast engine: the game in a single Int32Array
// ========================================
// A compact re-implementation of the rules for bots. It mirrors sim/engine.ts
// (which drives the real src/game code) decision by decision, and sim/fast/diff.ts
// checks the two stay identical. Copying a position is one typed-array copy.
//
// Implemented: 3-player free-for-all (Earth, Water, Fire), no Special cards.
// Reserved in the layout for later: Aeterna (4p), Air + wind + Tempest Barrier (2v2).

import { NEI, SHORE, lines, dist, N_HEX } from './board';

// ---------------- constants ----------------

export const EARTH = 0, WATER = 1, FIRE = 2, AETERNA = 3, AIR = 4;
export const EL_NAMES = ['earth', 'water', 'fire', 'aeterna', 'air'] as const;

// Hex bits
export const MTN = 1, FOREST = 2, FIRE_T = 4, LAKE = 8, OCEAN = 16, MINION = 32;
const FOG_SHIFT = 6, FOG_MASK = 3 << FOG_SHIFT; // fog count 0..3 (fog can stack)

// Action codes (0 = none). Names match src/game/types.ts.
export const ACTIONS = ['', 'uproot', 'raise-mountain', 'landslide', 'sprout', 'mosey', 'conjure', 'surf', 'rematerialize',
  'smoke-dash', 'flame-dash', 'firestorm', 'firewall', 'tides-embrace', 'ash-to-lush', 'bark-and-bough', 'aeternas-favor',
  'wind-shear', 'tempest-barrier', 'gale-force', 'change-bearing', 'special'] as const;
export const A = Object.fromEntries(ACTIONS.map((a, i) => [a, i])) as Record<string, number>;
const ELEMENTAL_ACTIONS: number[][] = [
  [A['uproot'], A['raise-mountain'], A['landslide'], A['sprout']],
  [A['mosey'], A['conjure'], A['surf'], A['rematerialize']],
  [A['smoke-dash'], A['flame-dash'], A['firestorm'], A['firewall']],
  [A['tides-embrace'], A['ash-to-lush'], A['bark-and-bough'], A['aeternas-favor']],
  [A['wind-shear'], A['tempest-barrier'], A['gale-force'], A['change-bearing']],
];

// Stages (names match sim/engine.ts)
export const ST = {
  SOT: 0, ACTION: 1, TARGET: 2, RM_ORDER: 3, RM_MOVE: 4, RM_PLACE: 5, RM_DEST: 6, LS_DESTROY: 7, CJ_PLACE: 8,
  CJ_SRC: 9, CJ_DST: 10, FD_ORDER: 11, FD_MOVE: 12, FS_PLACE: 13, FS_MOVE: 14, FOG: 15, FORCED: 16,
  AIR_KEEP: 17, AET_DEST: 18, AET_SRC: 19, AET_DST: 20, WS_SECOND: 21, RIDE: 22,
} as const;
export const STAGE_NAMES = ['sot', 'action', 'target', 'rm-order', 'rm-move', 'rm-place', 'rm-dest', 'ls-destroy', 'cj-place',
  'cj-src', 'cj-dst', 'fd-order', 'fd-move', 'fs-place', 'fs-move', 'fog', 'forced', 'air-keep', 'aet-dest', 'aet-src', 'aet-dst',
  'ws-second', 'ride'];
const THEN_ACTION = 0, THEN_END = 1;

// Supply slots
export const S_MTN = 0, S_FOREST = 1, S_LAKE = 2, S_FOG = 3, S_FIRE = 4, S_OCEAN = 5;

// ---------------- layout ----------------
const HEX = 0;                 // [1..41] hex bits
const POS = 42;                // [5] elemental positions (0 = not on board)
const MARK = 47;               // [5] action markers
const SUP = 52;                // [6] supplies
const CUR = 58;                // index into turn order
const TURNS = 59;
const WINNER = 60;             // -1 none, else elemental index
const DRAW = 61;
const STAGE = 62;
const P0 = 63, P1 = 64, P2 = 65; // stage parameters
const FORCED_EL = 66;          // elemental making a forced move
const TURN_START = 67;
const WIND_DIR = 68, AIR1 = 69, AIR2 = 70, TEMPEST = 71; // 2v2 (reserved)
const FOGQ = 72;               // [4] fog queue (hexes), FOGQ_N = count
const FOGQ_N = 76;
// Firestorm snapshot: up to 16 groups, each a 41-bit hex set in two words; used mask; placed hexes
const FS_N = 77, FS_USED = 78, FS_PLACED_N = 79, FS_PLACED = 80; // [3]
const FS_GROUPS = 83;          // [16 * 2]
const SIZE = FS_GROUPS + 32;

export type Mode = 'ffa3' | 'ffa4' | 'teams';

/**
 * Rule variants for balance experiments (simulation only; the app is unchanged).
 * Defaults are the current rules; sim/fast/diff.ts checks the defaults against the real game.
 * Set with RULES="firestormMax=2,fireBonusAt=3" in the environment.
 */
export interface Rules { firestormMax: number; fireBonusAt: number; uprootBase: number; uprootForest: number; forestsToWin: number }
export const DEFAULT_RULES: Rules = { firestormMax: 3, fireBonusAt: 4, uprootBase: 3, uprootForest: 4, forestsToWin: 3 };
export function rulesFromEnv(spec = process.env.RULES ?? ''): Rules {
  const r: any = { ...DEFAULT_RULES };
  for (const kv of spec.split(',').filter(Boolean)) {
    const [k, v] = kv.split('=');
    if (!(k in r)) throw new Error(`unknown rule ${k}`);
    r[k] = Number(v);
  }
  return r;
}
export interface Opt { k: string; h?: number; n?: number; id?: string }

const bitOf = (h: number) => (h < 32 ? [1 << h, 0] : [0, 1 << (h - 32)]);

export class FastGame {
  s: Int32Array;
  order: number[];
  rules: Rules = DEFAULT_RULES;
  constructor(public mode: Mode = 'ffa3', public maxTurns = 240, s?: Int32Array, rules?: Rules) {
    if (rules) this.rules = rules;
    if (mode !== 'ffa3') throw new Error(`fast engine: mode ${mode} not implemented yet`);
    this.order = [EARTH, WATER, FIRE];
    if (s) { this.s = s; return; }
    this.s = new Int32Array(SIZE);
    const st = this.s;
    st[WINNER] = -1;
    // Scenario 1
    st[POS + EARTH] = 32; st[POS + WATER] = 2; st[POS + FIRE] = 36;
    st[SUP + S_MTN] = 3; st[SUP + S_FOREST] = 3; st[SUP + S_LAKE] = 4; st[SUP + S_FOG] = 1; st[SUP + S_FIRE] = 10;
    st[HEX + 22] |= MTN;
    st[HEX + 9] |= LAKE; this.addFog(9);
    st[HEX + 24] |= FIRE_T;
    st[HEX + 19] |= MINION;
    st[TURN_START] = 32;
    this.enterTurn();
  }

  clone(): FastGame { return new FastGame(this.mode, this.maxTurns, this.s.slice(), this.rules); }

  // ---------------- basic accessors ----------------
  get cur(): number { return this.order[this.s[CUR]]; }
  get over(): boolean { return this.s[WINNER] >= 0 || this.s[DRAW] === 1; }
  get winner(): number { return this.s[WINNER]; }
  get draw(): boolean { return this.s[DRAW] === 1; }
  get turns(): number { return this.s[TURNS]; }
  get stage(): number { return this.s[STAGE]; }
  get decider(): number { return this.s[STAGE] === ST.FORCED ? this.s[FORCED_EL] : this.cur; }
  pos(el: number): number { return this.s[POS + el]; }
  hex(h: number): number { return this.s[HEX + h]; }
  has(h: number, bit: number): boolean { return (this.s[HEX + h] & bit) !== 0; }
  fog(h: number): number { return (this.s[HEX + h] & FOG_MASK) >> FOG_SHIFT; }
  supply(slot: number): number { return this.s[SUP + slot]; }
  marker(el: number): number { return this.s[MARK + el]; }
  count(bit: number): number { let n = 0; for (let h = 1; h <= N_HEX; h++) if (this.s[HEX + h] & bit) n++; return n; }
  minionHex(): number { for (let h = 1; h <= N_HEX; h++) if (this.s[HEX + h] & MINION) return h; return 0; }

  /** Elemental standing on h (Earth, Water, Fire), or -1. */
  elAt(h: number): number {
    const s = this.s;
    if (s[POS + EARTH] === h) return EARTH;
    if (s[POS + WATER] === h) return WATER;
    if (s[POS + FIRE] === h) return FIRE;
    return -1;
  }

  private addFog(h: number) { const f = this.fog(h); this.s[HEX + h] = (this.s[HEX + h] & ~FOG_MASK) | (Math.min(3, f + 1) << FOG_SHIFT); }
  private removeFog(h: number) { const f = this.fog(h); if (f > 0) this.s[HEX + h] = (this.s[HEX + h] & ~FOG_MASK) | ((f - 1) << FOG_SHIFT); }
  /** No tokens other than Fog, no Elemental, no Stone Minion. */
  isEmpty(h: number): boolean { return (this.s[HEX + h] & (MTN | FOREST | FIRE_T | LAKE | OCEAN | MINION)) === 0 && this.elAt(h) < 0; }
  private take(slot: number): boolean { if (this.s[SUP + slot] <= 0) return false; this.s[SUP + slot]--; return true; }
  /** Remove a token from a hex and return it to its owner's supply (Fog is never destroyed). */
  private destroy(h: number, bit: number) {
    if (!(this.s[HEX + h] & bit)) return;
    this.s[HEX + h] &= ~bit;
    const slot = bit === MTN ? S_MTN : bit === FOREST ? S_FOREST : bit === LAKE ? S_LAKE : bit === FIRE_T ? S_FIRE : S_OCEAN;
    this.s[SUP + slot]++;
  }

  // ---------------- movement rules ----------------
  canEarthEnter(h: number): boolean { return !this.has(h, OCEAN | FIRE_T); }
  canEarthPass(h: number): boolean {
    if (this.has(h, OCEAN | FIRE_T)) return false;
    if (this.fog(h) > 0 && this.elAt(h) < 0) return false; // Fog stops movement (quirk: not when an Elemental stands there)
    return true;
  }
  canEarthEnd(h: number): boolean { return !this.has(h, OCEAN | FIRE_T | MTN | MINION); }
  canWaterEnter(h: number): boolean { return !this.has(h, OCEAN | MTN | MINION); }
  canFireEnd(h: number): boolean { return !this.has(h, OCEAN | MTN | LAKE | MINION); }
  fireBonus(): number { return this.s[SUP + S_FIRE] <= this.rules.fireBonusAt ? 1 : 0; }

  /** getReachableHexes: BFS within range; enter/pass predicates. Excludes the start. */
  reach(start: number, range: number, enter: (h: number) => boolean, pass: (h: number) => boolean): number[] {
    const seen = new Uint8Array(42); seen[start] = 1;
    let frontier = [start];
    const out: number[] = [];
    for (let d = 0; d < range && frontier.length; d++) {
      const next: number[] = [];
      for (const c of frontier) for (const n of NEI[c]) {
        if (seen[n] || !enter(n)) continue;
        seen[n] = 1; out.push(n);
        if (pass(n)) next.push(n);
      }
      frontier = next;
    }
    return out;
  }

  // ---------------- conversions / effects ----------------
  private earthConversion(h: number) {
    if (this.has(h, LAKE)) { this.destroy(h, LAKE); if (this.take(S_FOREST)) this.s[HEX + h] |= FOREST; }
  }
  private waterConversion(h: number) {
    if (this.has(h, FIRE_T)) {
      this.destroy(h, FIRE_T);
      if (this.take(S_LAKE)) {
        this.s[HEX + h] |= LAKE;
        if (this.s[SUP + S_LAKE] === 0 && this.s[SUP + S_FOG] > 0 && this.take(S_FOG)) this.addFog(h);
      }
    }
  }
  private fireConversion(h: number) {
    if (this.has(h, FOREST)) { this.destroy(h, FOREST); if (this.take(S_FIRE)) this.s[HEX + h] |= FIRE_T; }
  }
  private setPos(el: number, h: number) { this.s[POS + el] = h; }

  /** Fire placed on Earth's hex: Earth must move, or Fire wins if Earth is trapped. */
  private fireOnEarth() {
    const e = this.s[POS + EARTH];
    if (!NEI[e].some(n => this.canEarthEnd(n))) { this.s[WINNER] = FIRE; return; }
    this.s[FORCED_EL] = EARTH + 1; // +1: 0 means none pending
  }
  private get forcedPending(): boolean { return this.s[FORCED_EL] > 0; }
  forcedTargets(): number[] {
    const el = this.s[STAGE] === ST.FORCED ? this.s[FORCED_EL] : this.s[FORCED_EL] - 1;
    if (el === EARTH) return NEI[this.s[POS + EARTH]].filter(n => this.canEarthEnd(n));
    return NEI[this.s[POS + FIRE]].filter(n => this.canFireEnd(n));
  }

  private checkWin() {
    const s = this.s;
    if (s[WINNER] >= 0) return;
    const e = s[POS + EARTH], w = s[POS + WATER], f = s[POS + FIRE];
    if (e === w || this.minionHex() === w || this.count(FOREST) >= this.rules.forestsToWin) { s[WINNER] = EARTH; return; }
    if (w === f) { s[WINNER] = WATER; return; }
    if (f === e || this.count(FIRE_T) >= 11) { s[WINNER] = FIRE; return; }
  }

  // ---------------- turn flow ----------------
  private enterTurn() { this.s[STAGE] = ST.SOT; }

  /** Jump to `el`'s start of turn (to ask "could they win if it were their turn now?"). */
  skipTo(el: number) {
    const s = this.s;
    s[CUR] = this.order.indexOf(el);
    s[FORCED_EL] = 0;
    s[TURN_START] = s[POS + el];
    this.enterTurn();
  }

  /** How the game was won, for reports. */
  winReason(): string {
    if (this.draw) return 'draw (turn limit)';
    const e = this.pos(EARTH), w = this.pos(WATER), f = this.pos(FIRE);
    switch (this.winner) {
      case EARTH: return this.count(FOREST) >= this.rules.forestsToWin ? `${this.rules.forestsToWin} Forests` : this.minionHex() === w ? 'Stone Minion captured Water' : 'captured Water';
      case WATER: return w === f ? 'captured Fire' : 'Fire trapped';
      case FIRE: return this.count(FIRE_T) >= 11 ? 'all Fire placed' : f === e ? 'captured Earth' : 'Earth trapped';
    }
    return '?';
  }

  private endTurn() {
    const s = this.s;
    s[CUR] = (s[CUR] + 1) % this.order.length;
    s[FORCED_EL] = 0;
    s[TURN_START] = s[POS + this.cur];
    s[TURNS]++;
    if (s[TURNS] >= this.maxTurns) { s[DRAW] = 1; return; }
    this.enterTurn();
  }

  private goTo(then: number) { if (then === THEN_ACTION) this.s[STAGE] = ST.ACTION; else this.endTurn(); }

  private continueTo(then: number, fogAfter = false) {
    this.checkWin();
    if (this.over) return;
    if (this.forcedPending) {
      this.s[FORCED_EL] -= 1;
      this.s[STAGE] = ST.FORCED; this.s[P0] = then; this.s[P1] = fogAfter ? 1 : 0;
      return;
    }
    if (fogAfter) { this.startFog(then); return; }
    this.goTo(then);
  }

  private startFog(then: number) {
    const s = this.s;
    let n = 0;
    for (let h = 1; h <= N_HEX && n < 4; h++) if (this.fog(h) > 0) s[FOGQ + n++] = h;
    if (n === 0) { this.goTo(then); return; }
    s[FOGQ_N] = n; s[STAGE] = ST.FOG; s[P0] = then; s[P1] = 0;
  }

  private finishAction(id: number, fogAfter = false) {
    this.s[MARK + this.cur] = id;
    this.continueTo(THEN_END, fogAfter);
  }

  // ---------------- per-action targets (mirror ActionExecutor) ----------------
  sotTargets(): number[] {
    const me = this.cur, s = this.s;
    if (me === EARTH) {
      const m = this.minionHex(); if (!m) return [];
      return NEI[m].filter(n => n !== s[POS + EARTH] && !this.has(n, OCEAN));
    }
    if (me === WATER) {
      const w = s[POS + WATER];
      const set = new Set<number>();
      for (const n of NEI[w]) if (this.canWaterEnter(n)) set.add(n);
      for (let h = 1; h <= N_HEX; h++) {
        if (h === w) continue;
        if ((this.has(h, LAKE) || this.fog(h) > 0) && !this.has(h, MTN | OCEAN | MINION)) set.add(h);
      }
      return [...set];
    }
    if (me === FIRE) {
      const f = s[POS + FIRE];
      const set = new Set<number>();
      if (!this.has(f, FIRE_T)) set.add(f);
      for (let h = 1; h <= N_HEX; h++) {
        if (!this.has(h, FIRE_T)) continue;
        for (const n of NEI[h]) if ((this.hex(n) & (MTN | FOREST | FIRE_T | LAKE | OCEAN)) === 0 && !this.has(n, MINION) && this.elAt(n) < 0) set.add(n);
      }
      return [...set];
    }
    return [];
  }

  uprootTargets(): number[] {
    const range = this.count(FOREST) > 0 ? this.rules.uprootForest : this.rules.uprootBase;
    return this.reach(this.s[POS + EARTH], range, h => this.canEarthEnter(h), h => this.canEarthPass(h)).filter(h => this.canEarthEnd(h));
  }
  rmMoveTargets(): number[] { const e = this.s[POS + EARTH]; return [e, ...NEI[e].filter(n => this.canEarthEnd(n))]; }
  allMountainsPlaced(): boolean { return this.s[SUP + S_MTN] <= 0; }
  rmPlaceTargets(): number[] {
    const out: number[] = [];
    if (!this.allMountainsPlaced()) { for (let h = 1; h <= N_HEX; h++) if (this.isEmpty(h) && !this.has(h, OCEAN)) out.push(h); }
    else for (let h = 1; h <= N_HEX; h++) if (this.has(h, MTN)) out.push(h);
    return out;
  }
  rmDests(src: number): number[] { const out: number[] = []; for (let h = 1; h <= N_HEX; h++) if (h !== src && this.isEmpty(h) && !this.has(h, OCEAN)) out.push(h); return out; }
  landslideTargets(): number[] {
    const e = this.s[POS + EARTH], range = this.count(MTN);
    if (range === 0) return [e];
    return [e, ...this.reach(e, range, h => this.canEarthEnter(h), h => this.canEarthPass(h)).filter(h => this.canEarthEnd(h))];
  }
  mountainHexes(): number[] { const out: number[] = []; for (let h = 1; h <= N_HEX; h++) if (this.has(h, MTN)) out.push(h); return out; }
  sproutTargets(): number[] {
    const out: number[] = [];
    for (let h = 1; h <= N_HEX; h++) if (this.has(h, LAKE) && NEI[h].some(n => this.has(n, FOREST))) out.push(h);
    return out;
  }
  moseyTargets(): number[] { const w = this.s[POS + WATER]; return [w, ...NEI[w].filter(n => this.canWaterEnter(n))]; }
  conjureTargets(): number[] {
    const w = this.s[POS + WATER], out: number[] = [];
    if (this.s[SUP + S_LAKE] > 0) { for (let h = 1; h <= N_HEX; h++) if (dist(w, h) <= 3 && this.isEmpty(h) && !this.has(h, OCEAN)) out.push(h); }
    else for (let h = 1; h <= N_HEX; h++) if (this.has(h, LAKE) && this.conjureDests(h).length > 0) out.push(h);
    return out;
  }
  conjureDests(src: number): number[] {
    const w = this.s[POS + WATER], out: number[] = [];
    for (let h = 1; h <= N_HEX; h++) if (h !== src && dist(w, h) <= 3 && this.isEmpty(h) && !this.has(h, OCEAN)) out.push(h);
    return out;
  }
  surfTargets(): number[] {
    const w = this.s[POS + WATER];
    if (!SHORE[w]) return [];
    const out: number[] = [];
    for (let h = 1; h <= N_HEX; h++) if (h !== w && SHORE[h] && this.isEmpty(h)) out.push(h);
    return out;
  }
  fogHexes(): number[] { const out: number[] = []; for (let h = 1; h <= N_HEX; h++) if (this.fog(h) > 0) out.push(h); return out; }
  smokeTargets(): number[] {
    const set = new Set<number>();
    for (const l of lines(this.s[POS + FIRE], 2 + this.fireBonus())) for (const h of l) {
      if (this.canFireEnd(h)) set.add(h);
      if (this.fog(h) > 0) break;
    }
    return [...set];
  }
  flameTargets(): number[] {
    const set = new Set<number>();
    for (const l of lines(this.s[POS + FIRE], 3 + this.fireBonus())) for (const h of l) {
      if (this.canFireEnd(h)) set.add(h);
      if (this.has(h, MTN | LAKE) || this.fog(h) > 0) break;
    }
    return [...set];
  }
  canFlameDashPlaceFirst(): boolean { return !this.has(this.s[POS + FIRE], FIRE_T) && this.s[SUP + S_FIRE] > 0; }

  /** getConnectedFire: fire hexes connected to start (start included); does not expand out of Fog hexes. */
  connectedFire(start: number): number[] {
    const seen = new Uint8Array(42); seen[start] = 1;
    const out = [start], q = [start];
    while (q.length) {
      const c = q.shift()!;
      if (c !== start && this.fog(c) > 0) continue;
      for (const n of NEI[c]) if (!seen[n] && this.has(n, FIRE_T)) { seen[n] = 1; out.push(n); q.push(n); }
    }
    return out;
  }
  fireGroups(): number[][] {
    const visited = new Uint8Array(42), groups: number[][] = [];
    for (let h = 1; h <= N_HEX; h++) {
      if (!this.has(h, FIRE_T) || visited[h]) continue;
      const g = this.connectedFire(h);
      groups.push(g);
      for (const x of g) visited[x] = 1;
    }
    return groups;
  }
  fsPlacementTargets(groups: number[][]): number[] {
    const set = new Set<number>();
    for (const g of groups) for (const fh of g) for (const n of NEI[fh]) {
      if (this.has(n, MTN | LAKE | FIRE_T)) continue;
      const el = this.elAt(n);
      if (el >= 0 && el !== EARTH && el !== FIRE) continue;
      // No other tokens left (the Stone Minion and Elementals are not tokens), or a Forest (which burns)
      if (this.has(n, FOREST) || !this.has(n, OCEAN)) set.add(n);
    }
    return [...set];
  }
  fsMoveTargets(): number[] {
    const f = this.s[POS + FIRE], bonus = this.fireBonus();
    const set = new Set<number>([f]);
    if (this.has(f, FIRE_T)) {
      const con = this.connectedFire(f);
      const inCon = new Uint8Array(42);
      for (const h of con) { set.add(h); inCon[h] = 1; }
      if (bonus) for (const h of con) for (const n of NEI[h]) if (!inCon[n] && this.canFireEnd(n)) set.add(n);
    } else if (bonus) {
      for (const n of NEI[f]) if (this.canFireEnd(n)) set.add(n);
    }
    return [...set];
  }
  firewallPreview(dirHex: number): number[] {
    for (const l of lines(this.s[POS + FIRE], 3)) {
      if (!l.includes(dirHex)) continue;
      return l.filter(h => {
        if (this.has(h, MINION)) return false;
        const el = this.elAt(h);
        if (el >= 0 && el !== EARTH) return false;
        return (this.hex(h) & (MTN | FIRE_T | LAKE | OCEAN)) === 0;
      });
    }
    return [];
  }

  private actionAvailable(id: number): boolean {
    switch (ACTIONS[id]) {
      case 'uproot': return this.uprootTargets().length > 0;
      case 'raise-mountain': return true; // can always stay put
      case 'landslide': return true;
      case 'sprout': return this.sproutTargets().length > 0;
      case 'mosey': return true;
      case 'conjure': return this.conjureTargets().length > 0;
      case 'surf': return this.surfTargets().length > 0;
      case 'rematerialize': return this.fogHexes().length > 0;
      case 'smoke-dash': return this.smokeTargets().length > 0;
      case 'flame-dash': return this.flameTargets().length > 0;
      case 'firestorm': return this.fsPlacementTargets(this.fireGroups()).length > 0;
      case 'firewall': return true;
      default: return false;
    }
  }

  private targetsFor(id: number): number[] {
    switch (ACTIONS[id]) {
      case 'uproot': return this.uprootTargets();
      case 'landslide': return this.landslideTargets();
      case 'sprout': return this.sproutTargets();
      case 'mosey': return this.moseyTargets();
      case 'surf': return this.surfTargets();
      case 'rematerialize': return this.fogHexes();
      case 'smoke-dash': return this.smokeTargets();
      default: return [];
    }
  }

  // ---------------- firestorm snapshot helpers ----------------
  private fsGroup(i: number): number[] {
    const a = this.s[FS_GROUPS + i * 2], b = this.s[FS_GROUPS + i * 2 + 1], out: number[] = [];
    for (let h = 1; h <= N_HEX; h++) if (h < 32 ? (a & (1 << h)) : (b & (1 << (h - 32)))) out.push(h);
    return out;
  }
  private fsUnused(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.s[FS_N]; i++) if (!(this.s[FS_USED] & (1 << i))) out.push(i);
    return out;
  }

  // ---------------- options ----------------
  options(): Opt[] {
    if (this.over) return [];
    const s = this.s, me = this.cur;
    const hx = (k: string, hs: number[]) => hs.map(h => ({ k, h }) as Opt);
    switch (s[STAGE]) {
      case ST.SOT: return [{ k: 'skip' } as Opt].concat(hx('sot', this.sotTargets()));
      case ST.ACTION: {
        const opts: Opt[] = [];
        for (const id of ELEMENTAL_ACTIONS[me]) if (id !== s[MARK + me] && this.actionAvailable(id)) opts.push({ k: 'act', id: ACTIONS[id] });
        if (opts.length === 0) opts.push({ k: 'pass' });
        return opts;
      }
      case ST.TARGET: {
        if (s[P0] === A['firewall']) return lines(s[POS + FIRE], 3).map(l => ({ k: 't', h: l[0] }));
        return hx('t', this.targetsFor(s[P0]));
      }
      case ST.RM_ORDER: case ST.FD_ORDER: return [{ k: 'move-first' }, { k: 'place-first' }];
      case ST.RM_MOVE: return hx('t', this.rmMoveTargets());
      case ST.RM_PLACE: return hx('t', this.rmPlaceTargets());
      case ST.RM_DEST: return hx('t', this.rmDests(s[P0]));
      case ST.LS_DESTROY: return [{ k: 'none' } as Opt].concat(hx('t', this.mountainHexes()));
      case ST.CJ_PLACE: return hx('t', this.conjureTargets().filter(h => h !== s[P0]));
      case ST.CJ_SRC: { const o = hx('t', this.conjureTargets()); if (s[P0] > 0) o.push({ k: 'done' }); return o; }
      case ST.CJ_DST: return hx('t', this.conjureDests(s[P0]));
      case ST.FD_MOVE: return hx('t', this.flameTargets());
      case ST.FS_PLACE: {
        const o = hx('t', this.fsPlacementTargets(this.fsUnused().map(i => this.fsGroup(i))));
        if (s[FS_PLACED_N] > 0) o.push({ k: 'done' });
        return o;
      }
      case ST.FS_MOVE: return hx('t', this.fsMoveTargets());
      case ST.FOG: { const f = s[FOGQ]; return hx('t', [f, ...NEI[f]]); }
      case ST.FORCED: return hx('t', this.forcedTargets());
    }
    throw new Error(`options: stage ${STAGE_NAMES[s[STAGE]]} not implemented`);
  }

  // ---------------- apply ----------------
  apply(o: Opt) {
    const s = this.s, me = this.cur;
    switch (s[STAGE]) {
      case ST.SOT: {
        if (o.k === 'skip') { s[STAGE] = ST.ACTION; return; }
        const h = o.h!;
        if (me === EARTH) {
          // Stone Minion destroys tokens on its new hex (Fog is indestructible)
          for (const bit of [MTN, FOREST, FIRE_T, LAKE, OCEAN]) this.destroy(h, bit);
          for (let x = 1; x <= N_HEX; x++) s[HEX + x] &= ~MINION;
          s[HEX + h] |= MINION;
          this.continueTo(THEN_ACTION);
          return;
        }
        if (me === WATER) {
          const isMove = dist(s[POS + WATER], h) === 1;
          this.waterConversion(h);
          this.setPos(WATER, h);
          this.continueTo(THEN_ACTION, isMove);
          return;
        }
        if (me === FIRE) {
          if (this.take(S_FIRE)) { s[HEX + h] |= FIRE_T; if (h === s[POS + EARTH]) this.fireOnEarth(); }
          this.continueTo(THEN_ACTION);
          return;
        }
        throw new Error('sot not implemented');
      }

      case ST.ACTION: {
        if (o.k === 'pass') { this.endTurn(); return; }
        const id = A[o.id!];
        switch (o.id) {
          case 'raise-mountain': s[STAGE] = ST.RM_ORDER; return;
          case 'conjure':
            if (s[SUP + S_LAKE] > 0) { s[STAGE] = ST.CJ_PLACE; s[P0] = 0; } else { s[STAGE] = ST.CJ_SRC; s[P0] = 0; }
            return;
          case 'flame-dash':
            if (this.canFlameDashPlaceFirst()) s[STAGE] = ST.FD_ORDER; else { s[STAGE] = ST.FD_MOVE; s[P0] = 0; }
            return;
          case 'firestorm': {
            const groups = this.fireGroups().slice(0, 16);
            s[FS_N] = groups.length; s[FS_USED] = 0; s[FS_PLACED_N] = 0;
            groups.forEach((g, i) => {
              let a = 0, b = 0;
              for (const h of g) { const [x, y] = bitOf(h); a |= x; b |= y; }
              s[FS_GROUPS + i * 2] = a; s[FS_GROUPS + i * 2 + 1] = b;
            });
            s[STAGE] = ST.FS_PLACE;
            return;
          }
          default: s[STAGE] = ST.TARGET; s[P0] = id; return;
        }
      }

      case ST.TARGET: {
        const id = s[P0], name = ACTIONS[id], h = o.h!;
        if (name === 'landslide') { s[STAGE] = ST.LS_DESTROY; s[P0] = h; return; }
        let moseyMoved = false;
        switch (name) {
          case 'uproot': this.earthConversion(h); this.setPos(EARTH, h); break;
          case 'sprout': this.destroy(h, LAKE); if (this.take(S_FOREST)) s[HEX + h] |= FOREST; break;
          case 'mosey':
            if (h !== s[POS + WATER]) { this.waterConversion(h); this.setPos(WATER, h); moseyMoved = true; }
            break;
          case 'surf': this.setPos(WATER, h); break;
          case 'rematerialize': { const old = s[POS + WATER]; this.removeFog(h); this.addFog(old); this.setPos(WATER, h); break; }
          case 'smoke-dash': this.fireConversion(h); this.setPos(FIRE, h); break;
          case 'firewall': {
            const placed: number[] = [];
            for (const x of this.firewallPreview(h)) {
              if (this.has(x, FOREST)) this.destroy(x, FOREST);
              if (this.take(S_FIRE)) { s[HEX + x] |= FIRE_T; placed.push(x); }
            }
            if (placed.includes(s[POS + EARTH])) this.fireOnEarth();
            break;
          }
          default: throw new Error(`target ${name} not implemented`);
        }
        this.finishAction(id, moseyMoved);
        return;
      }

      case ST.RM_ORDER:
        if (o.k === 'move-first') { s[STAGE] = ST.RM_MOVE; s[P0] = 0; } else { s[STAGE] = ST.RM_PLACE; s[P0] = 0; }
        return;
      case ST.RM_MOVE: {
        const h = o.h!;
        if (h !== s[POS + EARTH]) { this.earthConversion(h); this.setPos(EARTH, h); }
        if (s[P0]) this.finishAction(A['raise-mountain']);
        else { s[STAGE] = ST.RM_PLACE; s[P0] = 1; }
        return;
      }
      case ST.RM_PLACE: {
        const moveDone = s[P0];
        if (this.allMountainsPlaced()) { s[STAGE] = ST.RM_DEST; s[P0] = o.h!; s[P1] = moveDone; return; }
        if (this.take(S_MTN)) s[HEX + o.h!] |= MTN;
        if (moveDone) this.finishAction(A['raise-mountain']);
        else { s[STAGE] = ST.RM_MOVE; s[P0] = 1; }
        return;
      }
      case ST.RM_DEST: {
        s[HEX + s[P0]] &= ~MTN; s[HEX + o.h!] |= MTN;
        if (s[P1]) this.finishAction(A['raise-mountain']);
        else { s[STAGE] = ST.RM_MOVE; s[P0] = 1; }
        return;
      }

      case ST.LS_DESTROY: {
        const move = s[P0];
        if (move !== s[POS + EARTH]) { this.earthConversion(move); this.setPos(EARTH, move); }
        if (o.k !== 'none') this.chainDestroy(o.h!);
        this.finishAction(A['landslide']);
        return;
      }

      case ST.CJ_PLACE: {
        const h = o.h!;
        if (s[P0] === 0) {
          const rest = this.conjureTargets().filter(x => x !== h);
          if (rest.length === 0 || s[SUP + S_LAKE] < 2) { this.placeLakes([h]); this.finishAction(A['conjure']); return; }
          s[P0] = h;
          return;
        }
        this.placeLakes([s[P0], h]);
        this.finishAction(A['conjure']);
        return;
      }
      case ST.CJ_SRC:
        if (o.k === 'done') { this.finishAction(A['conjure']); return; }
        s[P1] = s[P0]; s[P0] = o.h!; s[STAGE] = ST.CJ_DST;
        return;
      case ST.CJ_DST: {
        s[HEX + s[P0]] &= ~LAKE; s[HEX + o.h!] |= LAKE;
        const moved = s[P1] + 1;
        if (moved >= 2 || this.conjureTargets().length === 0) this.finishAction(A['conjure']);
        else { s[STAGE] = ST.CJ_SRC; s[P0] = moved; }
        return;
      }

      case ST.FD_ORDER:
        if (o.k === 'place-first') { if (this.take(S_FIRE)) s[HEX + s[POS + FIRE]] |= FIRE_T; s[P0] = 1; } else s[P0] = 0;
        s[STAGE] = ST.FD_MOVE;
        return;
      case ST.FD_MOVE: {
        const h = o.h!;
        this.fireConversion(h); this.setPos(FIRE, h);
        if (!s[P0] && !this.has(h, FIRE_T) && this.take(S_FIRE)) s[HEX + h] |= FIRE_T;
        this.finishAction(A['flame-dash']);
        return;
      }

      case ST.FS_PLACE: {
        if (o.k === 'done') { s[STAGE] = ST.FS_MOVE; return; }
        const h = o.h!;
        const unused = this.fsUnused();
        const gi = unused.find(i => this.fsGroup(i).some(fh => NEI[fh].includes(h)));
        if (gi !== undefined) s[FS_USED] |= 1 << gi;
        if (this.has(h, FOREST)) this.destroy(h, FOREST);
        if (this.take(S_FIRE)) s[HEX + h] |= FIRE_T;
        s[FS_PLACED + s[FS_PLACED_N]++] = h;
        const max = Math.min(s[FS_N], this.rules.firestormMax);
        const remaining = this.fsUnused();
        const next = s[FS_PLACED_N] < max && remaining.length > 0 ? this.fsPlacementTargets(remaining.map(i => this.fsGroup(i))) : [];
        if (next.length === 0) s[STAGE] = ST.FS_MOVE;
        return;
      }
      case ST.FS_MOVE: {
        const h = o.h!;
        if (h !== s[POS + FIRE]) { this.fireConversion(h); this.setPos(FIRE, h); }
        const e = s[POS + EARTH];
        for (let i = 0; i < s[FS_PLACED_N]; i++) if (s[FS_PLACED + i] === e) { this.fireOnEarth(); break; }
        this.finishAction(A['firestorm']);
        return;
      }

      case ST.FOG: {
        const from = s[FOGQ], to = o.h!;
        if (from !== to) { this.removeFog(from); this.addFog(to); }
        this.checkWin();
        if (this.over) return;
        for (let i = 1; i < s[FOGQ_N]; i++) s[FOGQ + i - 1] = s[FOGQ + i];
        s[FOGQ_N]--;
        if (s[FOGQ_N] > 0) return;
        this.goTo(s[P0]);
        return;
      }

      case ST.FORCED: {
        const el = s[FORCED_EL], h = o.h!;
        if (el === EARTH) this.earthConversion(h);
        this.setPos(el, h);
        s[FORCED_EL] = 0;
        this.checkWin();
        if (this.over) return;
        if (s[P1]) { this.startFog(s[P0]); return; }
        this.goTo(s[P0]);
        return;
      }
    }
    throw new Error(`apply: stage ${STAGE_NAMES[s[STAGE]]} not implemented`);
  }

  private placeLakes(hs: number[]) {
    const s = this.s;
    for (const h of hs.slice(0, 2)) {
      if (!this.take(S_LAKE)) continue;
      s[HEX + h] |= LAKE;
      if (s[SUP + S_LAKE] === 0 && s[SUP + S_FOG] > 0 && this.take(S_FOG)) this.addFog(h);
    }
  }

  private chainDestroy(start: number) {
    const s = this.s, done = new Uint8Array(42), stack = [start];
    while (stack.length) {
      const c = stack.pop()!;
      if (done[c]) continue;
      done[c] = 1;
      if (!this.has(c, MTN)) continue;
      this.destroy(c, MTN);
      for (const n of NEI[c]) {
        if (this.has(n, MTN)) stack.push(n);
        for (const bit of [FOREST, FIRE_T, LAKE, OCEAN]) this.destroy(n, bit);
      }
    }
  }

  /** Winners (team-aware later); empty on a draw. */
  winners(): number[] { return this.s[WINNER] >= 0 ? [this.s[WINNER]] : []; }
}
