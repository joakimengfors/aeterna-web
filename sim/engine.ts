// ========================================
// Headless turn engine for simulations
// ========================================
// Drives the real game logic (src/game) one decision at a time, reproducing the
// turn flow that src/ui/HexInteraction.ts runs with clicks and dialogs.
// Special Ability cards are left out on purpose (balance testing without them).

import { GameState } from '../src/game/GameState';
import { ActionExecutor } from '../src/game/ActionExecutor';
import { SpecialAbilityDeck } from '../src/game/SpecialAbilityDeck';
import { checkWinConditions } from '../src/game/WinChecker';
import { getLineHexes, getNeighbors } from '../src/game/HexGrid';
import { getActionsForElemental, getTeam, type ActionId, type ElementalType, type GameMode, type HexId } from '../src/game/types';

// The log is only for the UI; skip it in simulations (it also makes clone() slow).
GameState.prototype.addLog = function () {};

export type Mode = 'ffa3' | 'ffa4' | 'teams';

/** One choice at a decision point. `k` names the kind of choice, `h`/`n` carry its value. */
export interface Opt { k: string; h?: HexId; n?: number; id?: ActionId }

/** Where the turn is. Stages are immutable: transitions create new objects. */
type Stage =
  | { s: 'air-keep' }
  | { s: 'sot' }
  | { s: 'aet-dest'; src: HexId }
  | { s: 'action' }
  | { s: 'target'; id: ActionId }
  | { s: 'rm-order' }
  | { s: 'rm-move'; placeDone: boolean }
  | { s: 'rm-place'; moveDone: boolean }
  | { s: 'rm-dest'; src: HexId; moveDone: boolean }
  | { s: 'ls-destroy'; move: HexId }
  | { s: 'cj-place'; first: HexId | null }
  | { s: 'cj-src'; moved: number }
  | { s: 'cj-dst'; src: HexId; moved: number }
  | { s: 'fd-order' }
  | { s: 'fd-move'; placedFirst: boolean }
  | { s: 'fs-place'; groups: FireGroup[]; used: string[]; placed: HexId[] }
  | { s: 'fs-move'; placed: HexId[] }
  | { s: 'aet-src'; id: ActionId }
  | { s: 'aet-dst'; id: ActionId; src: HexId }
  | { s: 'ws-second'; first: HexId }
  | { s: 'fog'; queue: HexId[]; wind: boolean; then: Cont }
  | { s: 'forced'; then: Cont; fog: boolean }
  | { s: 'ride' };

/** Fire group snapshot taken when Firestorm starts (as the UI does). */
type FireGroup = { id: string; hexes: HexId[] };
const asSets = (gs: FireGroup[]) => gs.map(g => ({ id: g.id, hexes: new Set(g.hexes) }));

/** What happens after a forced move / fog phase: continue to the action, or wrap up the turn. */
type Cont = 'action' | 'end';

function fastClone(gs: GameState): GameState {
  const c = Object.create(GameState.prototype) as GameState;
  c.board = new Map();
  for (const [id, hex] of gs.board) c.board.set(id, { tokens: [...hex.tokens], elemental: hex.elemental, stoneMinion: hex.stoneMinion });
  c.players = new Map();
  for (const [t, p] of gs.players) c.players.set(t, { ...p, supplies: { ...p.supplies } });
  c.turnOrder = gs.turnOrder;
  c.playerCount = gs.playerCount;
  c.currentPlayerIndex = gs.currentPlayerIndex;
  c.turnNumber = gs.turnNumber;
  c.phase = gs.phase;
  c.specialDeck = gs.specialDeck; // unused: no Special cards in simulations
  c.log = [];
  c.winner = gs.winner;
  c.pendingAction = gs.pendingAction;
  c.pendingSteps = [];
  c.stepInstruction = '';
  c.sotUsed = gs.sotUsed;
  c.pendingForcedMove = gs.pendingForcedMove ? { player: gs.pendingForcedMove.player, validTargets: [...gs.pendingForcedMove.validTargets] } : null;
  c.pendingFogMove = gs.pendingFogMove;
  c.mode = gs.mode;
  c.airHexes = [...gs.airHexes];
  c.windDir = gs.windDir;
  c.tempestBarrier = gs.tempestBarrier;
  c.turnStartHex = gs.turnStartHex;
  c.localPlayer = null;
  return c;
}

export function newGame(mode: Mode): GameState {
  const gs = mode === 'teams' ? new GameState(4, 'teams' as GameMode) : new GameState(mode === 'ffa4' ? 4 : 3);
  gs.specialDeck = new SpecialAbilityDeck(gs.is4Player);
  return gs;
}

export class Sim {
  stage: Stage = { s: 'sot' };
  /** Turns played (one per player turn). */
  turns = 0;
  draw = false;

  constructor(public gs: GameState, public maxTurns = 240) {
    this.enterTurn();
  }

  clone(): Sim {
    const c = Object.create(Sim.prototype) as Sim;
    c.gs = fastClone(this.gs);
    c.stage = this.stage;
    c.turns = this.turns;
    c.draw = this.draw;
    c.maxTurns = this.maxTurns;
    return c;
  }

  get ex(): ActionExecutor { return new ActionExecutor(this.gs); }
  get over(): boolean { return !!this.gs.winner || this.draw; }

  /** The elemental who makes the current decision (a forced move is chosen by the displaced player). */
  get decider(): ElementalType {
    if (this.stage.s === 'forced' && this.gs.pendingForcedMove) return this.gs.pendingForcedMove.player;
    return this.gs.currentPlayer;
  }

  private checkWin() {
    if (this.gs.winner) return;
    const w = checkWinConditions(this.gs);
    if (w) this.gs.winner = w;
  }

  // ---------------- turn boundaries ----------------

  /** Jump to `player`'s start of turn (used to ask "could they win if it were their turn now?"). */
  skipTo(player: ElementalType) {
    this.gs.currentPlayerIndex = this.gs.turnOrder.indexOf(player);
    this.gs.pendingForcedMove = null;
    this.gs.pendingFogMove = false;
    this.gs.turnStartHex = this.gs.getPlayer(player).hexId;
    this.enterTurn();
  }

  /** Position key (for de-duplicating transpositions in turn enumeration). */
  key(): string {
    const gs = this.gs;
    let k = '';
    for (const [id, hex] of gs.board) {
      if (hex.tokens.length || hex.elemental || hex.stoneMinion) {
        k += id + (hex.elemental ?? '').slice(0, 2) + (hex.stoneMinion ? 'M' : '') + hex.tokens.map(t => t.slice(0, 2)).sort().join('') + ';';
      }
    }
    for (const t of gs.turnOrder) k += (gs.getPlayer(t).actionMarker ?? '-') + ',';
    return k + '|' + gs.airHexes.join('/') + '|' + gs.windDir + '|' + (gs.tempestBarrier ? 1 : 0) + '|' + gs.currentPlayerIndex
      + '|' + (gs.winner ?? '') + '|' + (this.draw ? 1 : 0) + '|' + JSON.stringify(this.stage);
  }

  enterTurn() {
    const gs = this.gs;
    if (gs.currentPlayer === 'aeterna') {
      // Balance is checked before the start-of-turn duplication
      const e = gs.getElementalPower('earth'), w = gs.getElementalPower('water'), f = gs.getElementalPower('fire');
      if (e === w && w === f) { gs.winner = 'aeterna'; return; }
    }
    if (gs.currentPlayer === 'air' && gs.airHexes.length > 1) {
      if (gs.airHexes[0] === gs.airHexes[1]) this.ex.removeAirMeeple(gs.airHexes[0]);
      else { this.stage = { s: 'air-keep' }; return; }
    }
    this.stage = { s: 'sot' };
  }

  private endTurn() {
    // 2v2: a player who ended their move on an Air meeple may ride the wind
    if (this.stage.s !== 'ride' && this.ex.getWindRideTarget() !== null) {
      this.stage = { s: 'ride' };
      return;
    }
    this.gs.advanceTurn();
    this.turns++;
    if (this.turns >= this.maxTurns) { this.draw = true; return; }
    this.enterTurn();
  }

  /** After something that may have displaced an elemental: forced move first, then (optional fog phase, then) `then`. */
  private continueTo(then: Cont, fogAfter = false) {
    this.checkWin();
    if (this.over) return;
    if (this.gs.pendingForcedMove) { this.stage = { s: 'forced', then, fog: fogAfter }; return; }
    if (fogAfter) { this.startFog(then); return; }
    this.goTo(then);
  }

  private goTo(then: Cont) {
    if (then === 'action') this.stage = { s: 'action' };
    else this.endTurn();
  }

  private startFog(then: Cont) {
    const fogs = this.ex.getFogTokenHexes();
    if (fogs.length === 0) { this.goTo(then); return; }
    this.stage = { s: 'fog', queue: fogs, wind: false, then };
  }

  private finishAction(id: ActionId, fogAfter = false) {
    this.gs.getPlayer(this.gs.currentPlayer).actionMarker = id;
    this.continueTo('end', fogAfter);
  }

  // ---------------- options ----------------

  options(): Opt[] {
    if (this.over) return [];
    const gs = this.gs, ex = this.ex, st = this.stage, me = gs.currentPlayer;
    const hexes = (k: string, hs: HexId[]): Opt[] => hs.map(h => ({ k, h }));

    switch (st.s) {
      case 'air-keep':
        return hexes('keep', [...new Set(gs.airHexes)]);

      case 'sot': {
        const opts: Opt[] = [{ k: 'skip' }];
        if (me === 'aeterna') return opts.concat(hexes('dup', ex.getSOTValidTargets()));
        if (me === 'air') {
          for (let i = 0; i < 6; i++) if (i !== gs.windDir) opts.push({ k: 'compass', n: i });
          return opts.concat(hexes('spread', ex.getAirSpreadTargets()));
        }
        return opts.concat(hexes('sot', ex.getSOTValidTargets()));
      }
      case 'aet-dest':
        return hexes('dup-to', ex.getAeternaSOTDestTargets(st.src));

      case 'action': {
        const player = gs.getPlayer(me);
        const opts: Opt[] = [];
        for (const a of getActionsForElemental(me)) {
          if (a.id === 'special' || a.id === player.actionMarker) continue;
          if (this.actionAvailable(a.id)) opts.push({ k: 'act', id: a.id });
        }
        if (opts.length === 0) opts.push({ k: 'pass' });
        return opts;
      }

      case 'target': {
        if (st.id === 'firewall') {
          // One choice per direction: the first hex of each line
          const fire = gs.getPlayer('fire').hexId;
          return getLineHexes(fire, 3).map(l => ({ k: 't', h: l.hexes[0] }));
        }
        if (st.id === 'aeternas-favor') {
          return ex.getAeternasFavorTargets().map(t => ({ k: 'favor', n: ['earth', 'water', 'fire'].indexOf(t.type) }));
        }
        return hexes('t', ex.getValidTargets(st.id));
      }

      case 'rm-order': return [{ k: 'move-first' }, { k: 'place-first' }];
      case 'rm-move': return hexes('t', ex.getValidTargets('raise-mountain'));
      case 'rm-place': return hexes('t', ex.getRaiseMountainPlaceTargets());
      case 'rm-dest': return hexes('t', ex.getRaiseMountainMoveDests(st.src));
      case 'ls-destroy': return [{ k: 'none' } as Opt].concat(hexes('t', ex.getLandslideDestroyTargets()));
      case 'cj-place': return hexes('t', ex.getValidTargets('conjure').filter(h => h !== st.first));
      case 'cj-src': {
        const opts = hexes('t', ex.getValidTargets('conjure'));
        if (st.moved > 0) opts.push({ k: 'done' });
        return opts;
      }
      case 'cj-dst': return hexes('t', ex.getConjureMoveDests(st.src));
      case 'fd-order': return [{ k: 'move-first' }, { k: 'place-first' }];
      case 'fd-move': return hexes('t', ex.getFlameDashTargets());
      case 'fs-place': {
        const opts = hexes('t', ex.getFirestormPlacementTargetsForGroups(asSets(st.groups.filter(g => !st.used.includes(g.id)))));
        if (st.placed.length > 0) opts.push({ k: 'done' });
        return opts;
      }
      case 'fs-move': return hexes('t', ex.getFirestormMoveTargets());
      case 'aet-src': return hexes('t', ex.getValidTargets(st.id));
      case 'aet-dst': {
        const dests = st.id === 'tides-embrace' ? ex.getTidesEmbraceMoveDests(st.src)
          : st.id === 'ash-to-lush' ? ex.getAshToLushMoveDests(st.src) : ex.getBarkAndBoughMoveDests(st.src);
        return hexes('t', dests);
      }
      case 'ws-second': return hexes('t', ex.getValidTargets('wind-shear'));
      case 'fog': {
        const fogHex = st.queue[0];
        return hexes('t', st.wind ? ex.getFogWindTargets(fogHex) : ex.getFogMoveTargets(fogHex, 1));
      }
      case 'forced': return hexes('t', gs.pendingForcedMove!.validTargets);
      case 'ride': return [{ k: 'ride' }, { k: 'stay' }];
    }
  }

  private actionAvailable(id: ActionId): boolean {
    const ex = this.ex;
    switch (id) {
      case 'aeternas-favor': return ex.getAeternasFavorTargets().length > 0;
      case 'change-bearing': return ex.getFogTokenHexes().length > 0;
      case 'firewall': return ex.getValidTargets('firewall').length > 0;
      default: return ex.getValidTargets(id).length > 0;
    }
  }

  // ---------------- applying a choice ----------------

  apply(o: Opt) {
    const gs = this.gs, ex = this.ex, st = this.stage, me = gs.currentPlayer;

    switch (st.s) {
      case 'air-keep':
        ex.removeAirMeeple(o.h!);
        this.stage = { s: 'sot' };
        return;

      case 'sot':
        if (o.k === 'skip') { this.stage = { s: 'action' }; return; }
        if (o.k === 'dup') { this.stage = { s: 'aet-dest', src: o.h! }; return; }
        if (o.k === 'compass') { ex.setWindDirection(o.n!); this.stage = { s: 'action' }; return; }
        // Earth / Water / Fire start of turn, or Air spreading Fire
        ex.executeSOT(o.h!);
        if (me === 'water' && gs.pendingFogMove) { gs.pendingFogMove = false; this.continueTo('action', true); return; }
        this.continueTo('action');
        return;

      case 'aet-dest':
        ex.executeAeternaSOT(st.src, o.h!);
        this.continueTo('action');
        return;

      case 'action': {
        if (o.k === 'pass') { this.endTurn(); return; }
        const id = o.id!;
        switch (id) {
          case 'raise-mountain': this.stage = { s: 'rm-order' }; return;
          case 'conjure':
            this.stage = (gs.getPlayer('water').supplies.lake ?? 0) > 0 ? { s: 'cj-place', first: null } : { s: 'cj-src', moved: 0 };
            return;
          case 'flame-dash':
            this.stage = ex.canFlameDashPlaceFirst() ? { s: 'fd-order' } : { s: 'fd-move', placedFirst: false };
            return;
          case 'firestorm': {
            const groups = ex.getFireGroups().map(g => ({ id: g.id, hexes: [...g.hexes] }));
            this.stage = { s: 'fs-place', groups, used: [], placed: [] };
            return;
          }
          case 'tides-embrace': case 'ash-to-lush': case 'bark-and-bough':
            this.stage = { s: 'aet-src', id };
            return;
          case 'change-bearing':
            gs.getPlayer(me).actionMarker = id;
            this.stage = { s: 'fog', queue: ex.getFogTokenHexes(), wind: true, then: 'end' };
            return;
          default:
            this.stage = { s: 'target', id };
            return;
        }
      }

      case 'target': {
        const id = st.id;
        if (id === 'aeternas-favor') {
          ex.executeAeternasFavor((['earth', 'water', 'fire'] as ElementalType[])[o.n!]);
          this.finishAction(id);
          return;
        }
        if (id === 'landslide') { this.stage = { s: 'ls-destroy', move: o.h! }; return; }
        if (id === 'wind-shear') { this.stage = { s: 'ws-second', first: o.h! }; return; }
        const before = gs.getPlayer('water').hexId;
        ex.executeAction(id, [o.h!]);
        ex.lastAirPush = null;
        const moseyMoved = id === 'mosey' && gs.getPlayer('water').hexId !== before;
        this.finishAction(id, moseyMoved);
        return;
      }

      case 'rm-order':
        this.stage = o.k === 'move-first' ? { s: 'rm-move', placeDone: false } : { s: 'rm-place', moveDone: false };
        return;
      case 'rm-move':
        ex.raiseMountainMove(o.h!);
        if (st.placeDone) this.finishAction('raise-mountain');
        else this.stage = { s: 'rm-place', moveDone: true };
        return;
      case 'rm-place':
        if (ex.allMountainsPlaced()) { this.stage = { s: 'rm-dest', src: o.h!, moveDone: st.moveDone }; return; }
        ex.raiseMountainPlace(o.h!);
        if (st.moveDone) this.finishAction('raise-mountain');
        else this.stage = { s: 'rm-move', placeDone: true };
        return;
      case 'rm-dest':
        ex.raiseMountainPlace(o.h!, st.src);
        if (st.moveDone) this.finishAction('raise-mountain');
        else this.stage = { s: 'rm-move', placeDone: true };
        return;

      case 'ls-destroy':
        ex.executeAction('landslide', o.k === 'none' ? [st.move] : [st.move, o.h!]);
        this.finishAction('landslide');
        return;

      case 'cj-place': {
        if (st.first === null) {
          // Only one hex available: place a single Lake
          const rest = ex.getValidTargets('conjure').filter(h => h !== o.h);
          if (rest.length === 0 || (gs.getPlayer('water').supplies.lake ?? 0) < 2) {
            ex.executeAction('conjure', [o.h!]);
            this.finishAction('conjure');
            return;
          }
          this.stage = { s: 'cj-place', first: o.h! };
          return;
        }
        ex.executeAction('conjure', [st.first, o.h!]);
        this.finishAction('conjure');
        return;
      }
      case 'cj-src':
        if (o.k === 'done') { this.finishAction('conjure'); return; }
        this.stage = { s: 'cj-dst', src: o.h!, moved: st.moved };
        return;
      case 'cj-dst': {
        ex.moveLake(st.src, o.h!);
        const moved = st.moved + 1;
        if (moved >= 2 || ex.getValidTargets('conjure').length === 0) this.finishAction('conjure');
        else this.stage = { s: 'cj-src', moved };
        return;
      }

      case 'fd-order':
        if (o.k === 'place-first') {
          const fire = gs.getPlayer('fire');
          if (gs.takeFromSupply('fire', 'fire')) gs.addToken(fire.hexId, 'fire');
          this.stage = { s: 'fd-move', placedFirst: true };
        } else {
          this.stage = { s: 'fd-move', placedFirst: false };
        }
        return;
      case 'fd-move':
        ex.executeFlameDashMove(o.h!, !st.placedFirst);
        this.finishAction('flame-dash');
        return;

      case 'fs-place': {
        if (o.k === 'done') { this.stage = { s: 'fs-move', placed: st.placed }; return; }
        // Which original group did this placement extend?
        const g = st.groups.filter(gr => !st.used.includes(gr.id)).find(gr => gr.hexes.some(fh => getNeighbors(fh).includes(o.h!)));
        ex.placeFirestormToken(o.h!);
        const used = g ? [...st.used, g.id] : st.used;
        const placed = [...st.placed, o.h!];
        const remaining = st.groups.filter(gr => !used.includes(gr.id));
        const max = Math.min(st.groups.length, 3);
        const next = placed.length < max && remaining.length > 0
          ? ex.getFirestormPlacementTargetsForGroups(asSets(remaining)) : [];
        this.stage = next.length > 0 ? { s: 'fs-place', groups: st.groups, used, placed } : { s: 'fs-move', placed };
        return;
      }
      case 'fs-move':
        ex.executeAction('firestorm', [...st.placed, o.h!]);
        this.finishAction('firestorm');
        return;

      case 'aet-src': {
        const id = st.id;
        const hex = gs.getHex(o.h!);
        const isMove = id === 'tides-embrace' ? hex.tokens.includes('ocean')
          : id === 'ash-to-lush' ? (gs.getPlayer('fire').supplies.fire ?? 0) <= 0
          : (gs.getPlayer('earth').supplies.forest ?? 0) <= 0;
        if (isMove) { this.stage = { s: 'aet-dst', id, src: o.h! }; return; }
        ex.executeAction(id, [o.h!]);
        this.finishAction(id);
        return;
      }
      case 'aet-dst':
        ex.executeAction(st.id, [st.src, o.h!]);
        this.finishAction(st.id);
        return;

      case 'ws-second':
        // Wind Shear: both meeples start on the same hex; executeWindShear handles pushes and Fire trails
        ex.executeAction('wind-shear', [st.first, o.h!]);
        ex.lastAirPush = null;
        this.finishAction('wind-shear');
        return;

      case 'fog': {
        const [fogHex, ...rest] = st.queue;
        ex.moveFog(fogHex, o.h!);
        this.checkWin();
        if (this.over) return;
        if (rest.length > 0) { this.stage = { s: 'fog', queue: rest, wind: st.wind, then: st.then }; return; }
        this.goTo(st.then);
        return;
      }

      case 'forced': {
        ex.executeForcedMove(o.h!);
        this.checkWin();
        if (this.over) return;
        if (st.fog) { this.startFog(st.then); return; }
        this.goTo(st.then);
        return;
      }

      case 'ride':
        if (o.k === 'ride') { ex.pushElemental(me); ex.lastAirPush = null; this.checkWin(); if (this.over) return; }
        this.endTurn();
        return;
    }
  }

  /** Final standing: which elementals count as winners. Empty on a draw. */
  winners(): ElementalType[] {
    const w = this.gs.winner;
    if (!w) return [];
    if (this.gs.isTeams) {
      const team = getTeam(w);
      return this.gs.turnOrder.filter(t => getTeam(t) === team);
    }
    return [w];
  }
}

/** How the game was won, for the report. */
export function winReason(sim: Sim): string {
  const gs = sim.gs;
  if (sim.draw) return 'draw (turn limit)';
  const w = gs.winner!;
  const at = (t: ElementalType) => gs.getPlayer(t).hexId;
  const minion = gs.getStoneMinionHex();
  if (w === 'aeterna') return 'balance';
  if (gs.isTeams) {
    if (getTeam(w) === 'ember') {
      if (gs.countTokensOnBoard('fire') >= 11) return 'all Fire placed';
      return at('fire') === at('earth') ? 'Earth captured' : 'Earth trapped';
    }
    if (at('water') === at('fire')) return 'Water captured Fire';
    if (minion === at('fire')) return 'Stone Minion captured Fire';
    if (at('earth') === at('fire')) return 'Earth captured Fire';
    return 'Fire trapped';
  }
  if (w === 'earth') {
    if (gs.countTokensOnBoard('forest') >= 3) return '3 Forests';
    return minion === at('water') ? 'Stone Minion captured Water' : 'captured Water';
  }
  if (w === 'water') return at('water') === at('fire') ? 'captured Fire' : 'Fire trapped';
  if (gs.countTokensOnBoard('fire') >= 11) return 'all Fire placed';
  return at('fire') === at('earth') ? 'captured Earth' : 'Earth trapped';
}
