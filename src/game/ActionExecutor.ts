// ========================================
// Action Executor - Core Game Logic
// ========================================
// Returns valid targets for each action step,
// and executes the action when targets are confirmed.

import type { GameState } from './GameState';
import type { ActionId, ElementalType, HexId, TokenType } from './types';
import { getNeighbors, isShore, getReachableHexes, getLinePath, getLineHexes, hexDistance, isStraightLine, getHexesInDirection, WIND_DIRECTIONS } from './HexGrid';
import { checkWinConditions, isTrapped } from './WinChecker';

export interface ActionStep {
  type: 'move' | 'place' | 'select-hex' | 'select-direction' | 'select-token' | 'optional';
  label: string;
  validTargets: HexId[];
  completed: boolean;
  selectedHex?: HexId;
}

export class ActionExecutor {
  /** Set when an Air action or a wind ride pushed an elemental (for UI animation). */
  lastAirPush: { type: ElementalType; from: HexId; to: HexId } | null = null;

  constructor(private state: GameState) {}

  // ==========================================
  // START OF TURN ABILITIES
  // ==========================================

  getSOTValidTargets(): HexId[] {
    const type = this.state.currentPlayer;
    switch (type) {
      case 'earth': return this.getStoneMinonMoveTargets();
      case 'water': return this.getWaterSOTTargets();
      case 'fire': return this.getFireSOTTargets();
      case 'aeterna': return this.getAeternaSOTSourceTargets();
      case 'air': return this.getAirSpreadTargets();
    }
  }

  private getStoneMinonMoveTargets(): HexId[] {
    const minionHex = this.state.getStoneMinionHex();
    if (minionHex === null) return [];
    const neighbors = getNeighbors(minionHex);
    const earthHex = this.state.getPlayer('earth').hexId;
    // 2v2: the Stone Minion cannot step onto its teammate Water
    const waterHex = this.state.isTeams ? this.state.getPlayer('water').hexId : null;
    return neighbors.filter(n => n !== earthHex && n !== waterHex && !this.state.isOceanHex(n));
  }

  private getWaterSOTTargets(): HexId[] {
    // Move 1 hex OR teleport to any Lake/Fog hex
    const water = this.state.getPlayer('water');
    const targets = new Set<HexId>();

    // Move 1
    for (const n of getNeighbors(water.hexId)) {
      if (this.canWaterEnter(n)) targets.add(n);
    }

    // Teleport to any Lake or Fog hex
    for (const [id, hex] of this.state.board) {
      if (id === water.hexId) continue;
      if (hex.tokens.includes('lake') || hex.tokens.includes('fog')) {
        if (!hex.tokens.includes('mountain') && !hex.tokens.includes('ocean') && !hex.stoneMinion && !this.teamBlocksWater(id)) {
          targets.add(id);
        }
      }
    }

    return [...targets];
  }

  private getFireSOTTargets(): HexId[] {
    const fire = this.state.getPlayer('fire');
    const targets: HexId[] = [];

    // Place Fire on current hex (if no fire there already)
    if (!this.state.hasToken(fire.hexId, 'fire')) {
      targets.push(fire.hexId);
    }

    // Place Fire on empty hex adjacent to existing fire
    for (const [id, hex] of this.state.board) {
      if (hex.tokens.includes('fire')) {
        for (const n of getNeighbors(id)) {
          const nHex = this.state.getHex(n);
          const nonFogTokens = nHex.tokens.filter(t => t !== 'fog');
          if (nonFogTokens.length === 0 && !nHex.stoneMinion && !nHex.elemental) {
            targets.push(n);
          }
        }
      }
    }

    return [...new Set(targets)];
  }

  executeSOT(targetHex: HexId) {
    const type = this.state.currentPlayer;
    switch (type) {
      case 'earth': this.executeEarthSOT(targetHex); break;
      case 'water': this.executeWaterSOT(targetHex); break;
      case 'fire': this.executeFireSOT(targetHex); break;
      case 'aeterna': break; // Aeterna SOT is 2-step, handled via executeAeternaSOT
      case 'air': this.executeAirSpread(targetHex); break;
    }
    this.state.sotUsed = true;

    // Check wins
    const winner = checkWinConditions(this.state);
    if (winner) this.state.winner = winner;
  }

  private executeEarthSOT(targetHex: HexId) {
    const hex = this.state.getHex(targetHex);

    // Stone Minion destroys tokens on destination (fog is indestructible)
    for (const token of [...hex.tokens]) {
      if (token === 'fog') continue;
      this.state.destroyToken(targetHex, token);
    }

    // Check if Water is on target hex -> capture
    if (hex.elemental === 'water') {
      // Earth wins via Stone Minion capture
    }

    this.state.setStoneMinion(targetHex);
    this.state.addLog(`Moved Stone Minion to hex ${targetHex}.`);
  }

  private executeWaterSOT(targetHex: HexId) {
    const water = this.state.getPlayer('water');
    const oldHex = water.hexId;
    const distance = hexDistance(oldHex, targetHex);
    const isMove = distance === 1 && getNeighbors(oldHex).includes(targetHex);

    // Handle conversion: if Water moves onto Fire token -> convert to Lake
    this.handleWaterConversion(targetHex);

    this.state.setElementalOnHex(targetHex, 'water');

    // Fog movement handled interactively by UI (only for 1-hex moves, not teleports)
    // Store whether this was a move (not teleport) so UI can trigger fog movement
    if (isMove) {
      this.state.pendingFogMove = true;
    }

    this.state.addLog(`Water start-of-turn: moved to hex ${targetHex}.`);
  }

  private executeFireSOT(targetHex: HexId) {
    if (!this.state.takeFromSupply('fire', 'fire')) return;
    this.state.addToken(targetHex, 'fire');

    // If placed on Earth's hex, Earth must move
    const earth = this.state.getPlayer('earth');
    if (targetHex === earth.hexId) {
      this.handleFireOnEarth();
    }

    this.state.addLog(`Fire start-of-turn: placed Fire on hex ${targetHex}.`);
  }

  // ==========================================
  // MAIN ACTION EXECUTION
  // ==========================================

  /** Get valid move targets for the selected action */
  getValidTargets(actionId: ActionId): HexId[] {
    const type = this.state.currentPlayer;
    switch (actionId) {
      // Earth
      case 'uproot': return this.getUprootTargets();
      case 'raise-mountain': return this.getRaiseMountainMoveTargets();
      case 'landslide': return this.getLandslideMoveTargets();
      case 'sprout': return this.getSproutTargets();
      // Water
      case 'mosey': return this.getMoseyTargets();
      case 'conjure': return this.getConjureTargets();
      case 'surf': return this.getSurfTargets();
      case 'rematerialize': return this.getRematerializeTargets();
      // Fire
      case 'smoke-dash': return this.getSmokeDashTargets();
      case 'flame-dash': return this.getFlameDashTargets();
      case 'firestorm': return this.getFirestormPlacementTargets();
      case 'firewall': return this.getFirewallDirectionHexes();
      // Aeterna
      case 'tides-embrace': return this.getTidesEmbraceTargets();
      case 'ash-to-lush': return this.getAshToLushTargets();
      case 'bark-and-bough': return this.getBarkAndBoughTargets();
      case 'aeternas-favor': return []; // Dialog-based, no hex targeting
      // Air
      case 'wind-shear': return this.getAirMoveTargets(this.state.airHexes[0], 3);
      case 'tempest-barrier': return this.getAirMoveTargets(this.state.airHexes[0], 1);
      case 'gale-force': return this.getGaleForceTargets();
      case 'change-bearing': return this.getFogTokenHexes();
      // Special
      case 'special': return [];
      default: return [];
    }
  }

  /** Execute an action with selected targets */
  executeAction(actionId: ActionId, targets: HexId[]): string {
    switch (actionId) {
      case 'uproot': return this.executeUproot(targets[0]);
      case 'raise-mountain': return this.executeRaiseMountain(targets[0], targets[1], targets[2]);
      case 'landslide': return this.executeLandslide(targets[0], targets[1]);
      case 'sprout': return this.executeSprout(targets[0]);
      case 'mosey': return this.executeMosey(targets[0]);
      case 'conjure': return this.executeConjure(targets);
      case 'surf': return this.executeSurf(targets[0]);
      case 'rematerialize': return this.executeRematerialize(targets[0]);
      case 'smoke-dash': return this.executeSmokeDash(targets[0]);
      case 'flame-dash': return this.executeFlameDash(targets[0]);
      case 'firestorm': return this.executeFirestorm(targets);
      case 'firewall': return this.executeFirewall(targets[0]);
      // Aeterna
      case 'tides-embrace': return this.executeTidesEmbrace(targets);
      case 'ash-to-lush': return this.executeAshToLush(targets);
      case 'bark-and-bough': return this.executeBarkAndBough(targets);
      case 'aeternas-favor': return ''; // Handled via executeAeternasFavor
      // Air
      case 'wind-shear': return this.executeWindShear(targets[0], targets[1]);
      case 'tempest-barrier': return this.executeTempestBarrier(targets[0]);
      case 'gale-force': return this.executeGaleForce(targets[0]);
      case 'change-bearing': return 'Change Bearing'; // Fog moves are applied interactively via moveFog
      default: return '';
    }
  }

  // ==========================================
  // EARTH ACTIONS
  // ==========================================

  private getUprootTargets(): HexId[] {
    const earth = this.state.getPlayer('earth');
    const hasForest = this.state.countTokensOnBoard('forest') > 0;
    const range = hasForest ? 4 : 3;
    return [...getReachableHexes(
      earth.hexId, range,
      (h) => this.canEarthEnter(h),
      (h) => this.canEarthPassThrough(h),
    )].filter(h => this.canEarthEnd(h));
  }

  private executeUproot(targetHex: HexId): string {
    const earth = this.state.getPlayer('earth');
    const oldHex = earth.hexId;

    // Lake conversion: if ending on Lake, convert to Forest
    this.handleEarthConversion(targetHex);

    this.state.setElementalOnHex(targetHex, 'earth');

    // Check capture
    if (this.state.getHex(targetHex).elemental === 'water') {
      // Actually both are on same hex after move
    }

    return `Uproot — moved from hex ${oldHex} to hex ${targetHex}`;
  }

  private getRaiseMountainMoveTargets(): HexId[] {
    const earth = this.state.getPlayer('earth');
    // Move up to 1 hex
    const targets: HexId[] = [earth.hexId]; // Can stay
    for (const n of getNeighbors(earth.hexId)) {
      if (this.canEarthEnd(n)) targets.push(n);
    }
    return targets;
  }

  /** True when every Mountain is on the board, so Raise Mountain moves one instead of placing. */
  allMountainsPlaced(): boolean {
    return (this.state.getPlayer('earth').supplies.mountain ?? 0) <= 0;
  }

  /**
   * Raise Mountain, place step. With Mountains in supply: empty hexes to place on.
   * With all Mountains on the board: the Mountains that can be picked up (then see getRaiseMountainMoveDests).
   */
  getRaiseMountainPlaceTargets(): HexId[] {
    const targets: HexId[] = [];
    if (!this.allMountainsPlaced()) {
      for (const [id] of this.state.board) {
        if (this.state.isHexEmpty(id) && !this.state.isOceanHex(id)) targets.push(id);
      }
    } else {
      for (const [id, hex] of this.state.board) {
        if (hex.tokens.includes('mountain')) targets.push(id);
      }
    }
    return targets;
  }

  /** Raise Mountain with all Mountains placed: empty hexes the picked-up Mountain can go to. */
  getRaiseMountainMoveDests(sourceHex: HexId): HexId[] {
    const targets: HexId[] = [];
    for (const [id] of this.state.board) {
      if (id !== sourceHex && this.state.isHexEmpty(id) && !this.state.isOceanHex(id)) targets.push(id);
    }
    return targets;
  }

  /** Raise Mountain, move step: move Earth (no-op if staying). */
  raiseMountainMove(targetHex: HexId) {
    const earth = this.state.getPlayer('earth');
    if (targetHex === earth.hexId) return;
    this.handleEarthConversion(targetHex);
    this.state.setElementalOnHex(targetHex, 'earth');
  }

  /** Raise Mountain, place step: place from supply, or move an existing Mountain (`fromHex`) when all are out. */
  raiseMountainPlace(targetHex: HexId, fromHex?: HexId) {
    if (fromHex !== undefined) {
      this.state.removeToken(fromHex, 'mountain');
      this.state.addToken(targetHex, 'mountain');
    } else if (this.state.takeFromSupply('earth', 'mountain')) {
      this.state.addToken(targetHex, 'mountain');
    }
  }

  /** targets: [moveHex, placeHex] or, with all Mountains placed, [moveHex, fromHex, toHex]. */
  private executeRaiseMountain(moveTarget: HexId, placeTarget: HexId, toHex?: HexId): string {
    this.raiseMountainMove(moveTarget);
    if (toHex !== undefined) {
      this.raiseMountainPlace(toHex, placeTarget);
      return `Raise Mountain — moved a Mountain from hex ${placeTarget} to hex ${toHex}`;
    }
    this.raiseMountainPlace(placeTarget);
    return `Raise Mountain — placed Mountain on hex ${placeTarget}`;
  }

  private getLandslideMoveTargets(): HexId[] {
    const earth = this.state.getPlayer('earth');
    const range = this.state.countTokensOnBoard('mountain');
    if (range === 0) return [earth.hexId];
    return [earth.hexId, ...[...getReachableHexes(
      earth.hexId, range,
      (h) => this.canEarthEnter(h),
      (h) => this.canEarthPassThrough(h),
    )].filter(h => this.canEarthEnd(h))];
  }

  /** After Landslide move, get mountains that can be destroyed */
  getLandslideDestroyTargets(): HexId[] {
    const targets: HexId[] = [];
    for (const [id, hex] of this.state.board) {
      if (hex.tokens.includes('mountain')) targets.push(id);
    }
    return targets;
  }

  private executeLandslide(moveTarget: HexId, destroyTarget?: HexId): string {
    const earth = this.state.getPlayer('earth');
    const oldHex = earth.hexId;

    if (moveTarget !== oldHex) {
      this.handleEarthConversion(moveTarget);
      this.state.setElementalOnHex(moveTarget, 'earth');
    }

    let destroyMsg = '';
    if (destroyTarget !== undefined) {
      destroyMsg = this.chainDestroyMountain(destroyTarget);
    }

    return `Landslide — moved to hex ${moveTarget}${destroyMsg}`;
  }

  /** Chain destroy a mountain and all adjacent tokens */
  private chainDestroyMountain(hexId: HexId): string {
    const destroyed: string[] = [];
    const toProcess: HexId[] = [hexId];
    const processed = new Set<HexId>();

    while (toProcess.length > 0) {
      const current = toProcess.pop()!;
      if (processed.has(current)) continue;
      processed.add(current);

      const hex = this.state.getHex(current);
      if (hex.tokens.includes('mountain')) {
        this.state.destroyToken(current, 'mountain');
        destroyed.push(`Mountain@${current}`);

        // Chain: destroy all adjacent tokens
        for (const n of getNeighbors(current)) {
          const nHex = this.state.getHex(n);
          for (const token of [...nHex.tokens]) {
            if (token === 'fog') continue; // Fog cannot be destroyed
            if (token === 'mountain') {
              toProcess.push(n); // Chain to adjacent mountains
            } else {
              this.state.destroyToken(n, token);
              destroyed.push(`${token}@${n}`);
            }
          }
        }
      }
    }

    return destroyed.length > 0 ? `. Destroyed: ${destroyed.join(', ')}` : '';
  }

  private getSproutTargets(): HexId[] {
    // Find Lakes adjacent to Forests
    const targets: HexId[] = [];
    for (const [id, hex] of this.state.board) {
      if (!hex.tokens.includes('lake')) continue;
      const neighbors = getNeighbors(id);
      for (const n of neighbors) {
        if (this.state.hasToken(n, 'forest')) {
          targets.push(id);
          break;
        }
      }
    }
    return targets;
  }

  private executeSprout(lakeHex: HexId): string {
    // Replace lake with forest
    this.state.destroyToken(lakeHex, 'lake');
    if (this.state.takeFromSupply('earth', 'forest')) {
      this.state.addToken(lakeHex, 'forest');
    }
    return `Sprout — replaced Lake on hex ${lakeHex} with Forest`;
  }

  // ==========================================
  // WATER ACTIONS
  // ==========================================

  private getMoseyTargets(): HexId[] {
    const water = this.state.getPlayer('water');
    const targets: HexId[] = [water.hexId]; // Can stay
    for (const n of getNeighbors(water.hexId)) {
      if (this.canWaterEnter(n)) targets.push(n);
    }
    return targets;
  }

  private executeMosey(targetHex: HexId): string {
    const water = this.state.getPlayer('water');
    const oldHex = water.hexId;
    if (targetHex === oldHex) return 'Mosey — stayed in place';

    this.handleWaterConversion(targetHex);
    this.state.setElementalOnHex(targetHex, 'water');
    // Fog movement handled interactively by UI

    return `Mosey — moved from hex ${oldHex} to hex ${targetHex}`;
  }

  private getConjureTargets(): HexId[] {
    const water = this.state.getPlayer('water');
    const supply = water.supplies.lake ?? 0;
    const targets: HexId[] = [];

    if (supply > 0) {
      // Place on empty hexes within 3 hexes
      for (const [id] of this.state.board) {
        if (hexDistance(water.hexId, id) <= 3 && this.state.isHexEmpty(id) && !this.state.isOceanHex(id)) {
          targets.push(id);
        }
      }
    } else {
      // Supply empty: pick up Lakes already on the board (see getConjureMoveDests)
      for (const [id, hex] of this.state.board) {
        if (hex.tokens.includes('lake') && this.getConjureMoveDests(id).length > 0) targets.push(id);
      }
    }
    return targets;
  }

  /** Conjure Lakes with an empty supply: empty hexes within 3 of Water a Lake on `sourceHex` can move to. */
  getConjureMoveDests(sourceHex: HexId): HexId[] {
    const water = this.state.getPlayer('water');
    const targets: HexId[] = [];
    for (const [id] of this.state.board) {
      if (id === sourceHex) continue;
      if (hexDistance(water.hexId, id) <= 3 && this.state.isHexEmpty(id) && !this.state.isOceanHex(id)) targets.push(id);
    }
    return targets;
  }

  /** Move a Lake (Conjure Lakes with an empty supply). Fog on the hex stays where it is. */
  moveLake(fromHex: HexId, toHex: HexId) {
    this.state.removeToken(fromHex, 'lake');
    this.state.addToken(toHex, 'lake');
  }

  /**
   * targets: up to 2 hexes to place Lakes on, or, with an empty supply,
   * [from1, to1, from2?, to2?] pairs of Lakes to move.
   */
  private executeConjure(targets: HexId[]): string {
    const water = this.state.getPlayer('water');

    if ((water.supplies.lake ?? 0) <= 0) {
      const moved: string[] = [];
      for (let i = 0; i + 1 < targets.length && i < 4; i += 2) {
        this.moveLake(targets[i], targets[i + 1]);
        moved.push(`${targets[i]}→${targets[i + 1]}`);
      }
      return `Conjure Lakes — moved Lake${moved.length > 1 ? 's' : ''} ${moved.join(', ')}`;
    }

    const placed: HexId[] = [];
    for (const hex of targets.slice(0, 2)) {
      if (this.state.takeFromSupply('water', 'lake')) {
        this.state.addToken(hex, 'lake');
        placed.push(hex);

        // Auto-place fog when last lake is placed
        if ((water.supplies.lake ?? 0) === 0 && (water.supplies.fog ?? 0) > 0) {
          if (this.state.takeFromSupply('water', 'fog')) {
            this.state.addToken(hex, 'fog');
          }
        }
      }
    }

    return `Conjure Lakes — placed Lakes on hex${placed.length > 1 ? 'es' : ''} ${placed.join(', ')}`;
  }

  private getSurfTargets(): HexId[] {
    const water = this.state.getPlayer('water');
    if (!isShore(water.hexId)) return []; // Must be on shore

    const targets: HexId[] = [];
    for (const [id] of this.state.board) {
      if (id === water.hexId) continue;
      if (isShore(id) && this.state.isHexEmpty(id) && !this.teamBlocksWater(id)) {
        targets.push(id);
      }
    }
    return targets;
  }

  private executeSurf(targetHex: HexId): string {
    this.state.setElementalOnHex(targetHex, 'water');
    // No fog movement on teleport
    return `Ocean Surf — teleported to shore hex ${targetHex}`;
  }

  private getRematerializeTargets(): HexId[] {
    // Find all fog token locations
    const targets: HexId[] = [];
    for (const [id, hex] of this.state.board) {
      if (hex.tokens.includes('fog') && !this.teamBlocksWater(id)) targets.push(id);
    }
    return targets;
  }

  private executeRematerialize(fogHex: HexId): string {
    const water = this.state.getPlayer('water');
    const oldHex = water.hexId;

    // Swap: Water goes to fog hex, fog goes to water's old hex
    // Lake stays where it was (on fog's hex)
    this.state.removeToken(fogHex, 'fog');
    this.state.addToken(oldHex, 'fog');
    this.state.setElementalOnHex(fogHex, 'water');

    return `Re-Materialize — swapped with Fog. Water to hex ${fogHex}, Fog to hex ${oldHex}`;
  }

  // ==========================================
  // FIRE ACTIONS
  // ==========================================

  private getSmokeDashTargets(): HexId[] {
    const fire = this.state.getPlayer('fire');
    const bonus = this.getFireMovementBonus();
    const range = 2 + bonus;
    const targets: HexId[] = [];

    // Straight line movement, ignoring terrain (but fog stops movement)
    const lines = getLineHexes(fire.hexId, range);
    for (const { hexes } of lines) {
      for (let i = 0; i < hexes.length; i++) {
        const h = hexes[i];
        if (this.canFireEnd(h)) targets.push(h);
        // Fog stops movement even though Smoke Dash ignores other terrain
        if (this.state.hasToken(h, 'fog')) break;
      }
    }

    return [...new Set(targets)];
  }

  private executeSmokeDash(targetHex: HexId): string {
    const fire = this.state.getPlayer('fire');
    const oldHex = fire.hexId;

    this.handleFireConversion(targetHex);
    this.state.setElementalOnHex(targetHex, 'fire');

    return `Smoke Dash — moved from hex ${oldHex} to hex ${targetHex}`;
  }

  getFlameDashTargets(): HexId[] {
    const fire = this.state.getPlayer('fire');
    const bonus = this.getFireMovementBonus();
    const range = 3 + bonus;
    const targets: HexId[] = [];

    const lines = getLineHexes(fire.hexId, range);
    for (const { hexes } of lines) {
      for (let i = 0; i < hexes.length; i++) {
        const h = hexes[i];
        if (this.canFireEnd(h)) targets.push(h);
        // Stop if blocked by mountain, lake, or fog (can't pass through)
        const hex = this.state.getHex(h);
        if (hex.tokens.includes('mountain') || hex.tokens.includes('lake') || hex.tokens.includes('fog')) break;
      }
    }

    return [...new Set(targets)];
  }

  /** Get Fire's own hex as a target for placing fire before moving */
  canFlameDashPlaceFirst(): boolean {
    const fire = this.state.getPlayer('fire');
    return !this.state.hasToken(fire.hexId, 'fire') && (fire.supplies.fire ?? 0) > 0;
  }

  /** Execute Flame Dash move (fire placement handled by UI) */
  executeFlameDashMove(targetHex: HexId, placeFireOnDest: boolean): string {
    const fire = this.state.getPlayer('fire');
    const oldHex = fire.hexId;

    this.handleFireConversion(targetHex);
    this.state.setElementalOnHex(targetHex, 'fire');

    if (placeFireOnDest && !this.state.hasToken(targetHex, 'fire')) {
      if (this.state.takeFromSupply('fire', 'fire')) {
        this.state.addToken(targetHex, 'fire');
      }
    }

    return `Flame Dash — moved to hex ${targetHex}${placeFireOnDest ? ', placed Fire' : ''}`;
  }

  private executeFlameDash(targetHex: HexId): string {
    return this.executeFlameDashMove(targetHex, true);
  }

  private getFirestormPlacementTargets(): HexId[] {
    return this.getFirestormPlacementTargetsForGroups(this.getFireGroups());
  }

  /** Get valid placement hexes adjacent to a specific set of fire group hexes */
  getFirestormPlacementTargetsForGroups(groups: { id: string; hexes: Set<HexId> }[]): HexId[] {
    const targets: HexId[] = [];
    for (const group of groups) {
      for (const fh of group.hexes) {
        for (const n of getNeighbors(fh)) {
          const nHex = this.state.getHex(n);
          if (nHex.tokens.includes('mountain') || nHex.tokens.includes('lake')) continue;
          if (nHex.tokens.includes('fire')) continue; // already has fire
          const nonFog = nHex.tokens.filter(t => t !== 'fog');
          if (nHex.elemental && nHex.elemental !== 'earth' && nHex.elemental !== 'fire') continue; // only Earth's hex may be set alight
          if (nonFog.length === 0 || nHex.tokens.includes('forest')) {
            targets.push(n);
          }
        }
      }
    }
    return [...new Set(targets)];
  }

  /** Snapshot all fire groups on the board (connected components) */
  getFireGroups(): { id: string; hexes: Set<HexId> }[] {
    const fireHexes = new Set<HexId>();
    for (const [id, hex] of this.state.board) {
      if (hex.tokens.includes('fire')) fireHexes.add(id);
    }
    const visited = new Set<HexId>();
    const groups: { id: string; hexes: Set<HexId> }[] = [];
    for (const fh of fireHexes) {
      if (visited.has(fh)) continue;
      const group = this.getConnectedFire(fh);
      const id = [...group].sort().join(',');
      groups.push({ id, hexes: group });
      for (const h of group) visited.add(h);
    }
    return groups;
  }

  /** Place a single firestorm fire token on the board immediately */
  placeFirestormToken(hex: HexId): void {
    if (this.state.hasToken(hex, 'forest')) {
      this.state.destroyToken(hex, 'forest');
    }
    if (this.state.takeFromSupply('fire', 'fire')) {
      this.state.addToken(hex, 'fire');
    }
    // If on Earth's hex, force Earth to move (handled later in UI)
  }

  /** Get firestorm movement targets (after placing fire tokens) */
  getFirestormMoveTargets(): HexId[] {
    const fire = this.state.getPlayer('fire');
    const bonus = this.getFireMovementBonus();
    const targets: HexId[] = [fire.hexId]; // Can stay

    if (this.state.hasToken(fire.hexId, 'fire')) {
      // On fire: move through connected fire only
      const connected = this.getConnectedFire(fire.hexId);
      for (const fh of connected) {
        targets.push(fh);
      }
      // Bonus (supply <= 4): can move 1 hex beyond connected fire
      if (bonus > 0) {
        for (const fh of connected) {
          for (const n of getNeighbors(fh)) {
            if (!connected.has(n) && this.canFireEnd(n)) {
              targets.push(n);
            }
          }
        }
      }
    } else if (bonus > 0) {
      // Not on fire but has bonus: can move 1 hex
      for (const n of getNeighbors(fire.hexId)) {
        if (this.canFireEnd(n)) targets.push(n);
      }
    }

    return [...new Set(targets)];
  }

  private getConnectedFire(start: HexId): Set<HexId> {
    const connected = new Set<HexId>();
    const queue: HexId[] = [start];
    connected.add(start);

    while (queue.length > 0) {
      const current = queue.shift()!;
      // Fog stops movement — can enter a fog+fire hex but can't continue through it
      if (current !== start && this.state.hasToken(current, 'fog')) continue;
      for (const n of getNeighbors(current)) {
        if (!connected.has(n) && this.state.hasToken(n, 'fire')) {
          connected.add(n);
          queue.push(n);
        }
      }
    }

    return connected;
  }

  private executeFirestorm(targets: HexId[]): string {
    // Fire tokens are already placed live during UI flow.
    // targets: [placed1, placed2, ..., moveTarget]
    // The last target is always the move target (may equal current position = no move)
    const moveTarget = targets[targets.length - 1];
    const placed = targets.slice(0, -1);

    // Move FIRST (before checking forced Earth move)
    if (moveTarget !== undefined && moveTarget !== this.state.getPlayer('fire').hexId) {
      this.handleFireConversion(moveTarget);
      this.state.setElementalOnHex(moveTarget, 'fire');
    }

    // THEN check if any placed fire is on Earth's hex (forced move happens after Fire moves)
    const earth = this.state.getPlayer('earth');
    for (const hex of placed) {
      if (hex === earth.hexId) {
        this.handleFireOnEarth();
      }
    }

    return `Firestorm — placed Fire on ${placed.join(', ')}${moveTarget && moveTarget !== this.state.getPlayer('fire').hexId ? `, moved to ${moveTarget}` : ''}`;
  }

  private getFirewallDirectionHexes(): HexId[] {
    // Return all hexes in all 6 directions (up to 3 each)
    const fire = this.state.getPlayer('fire');
    const lines = getLineHexes(fire.hexId, 3);
    const targets: HexId[] = [];
    for (const { hexes } of lines) {
      for (const h of hexes) targets.push(h);
    }
    return targets;
  }

  /** Get the actual hexes that would get fire in a firewall direction */
  getFirewallPreview(directionHex: HexId): HexId[] {
    const fire = this.state.getPlayer('fire');
    const path = getLinePath(fire.hexId, directionHex);
    if (!path) return [];

    // Extend to 3 hexes in that direction
    const lines = getLineHexes(fire.hexId, 3);
    for (const { hexes } of lines) {
      if (hexes.includes(directionHex)) {
        // Place fire on empty hexes, skip non-empty
        return hexes.filter(h => {
          const hex = this.state.getHex(h);
          if (hex.stoneMinion) return false;
          if (hex.elemental && hex.elemental !== 'earth') return false; // only Earth's hex may be set alight
          const nonFog = hex.tokens.filter(t => t !== 'fog' && t !== 'forest');
          return nonFog.length === 0; // empty, or a Forest (which burns)
        });
      }
    }
    return [];
  }

  private executeFirewall(directionHex: HexId): string {
    const toPlace = this.getFirewallPreview(directionHex);
    const placed: HexId[] = [];

    for (const hex of toPlace) {
      if (this.state.hasToken(hex, 'forest')) this.state.destroyToken(hex, 'forest');
      if (this.state.takeFromSupply('fire', 'fire')) {
        this.state.addToken(hex, 'fire');
        placed.push(hex);
      }
    }

    // Check if fire was placed on Earth's hex — forced move
    const earth = this.state.getPlayer('earth');
    for (const hex of placed) {
      if (hex === earth.hexId) {
        this.handleFireOnEarth();
        break;
      }
    }

    return `Firewall — placed Fire on hex${placed.length > 1 ? 'es' : ''} ${placed.join(', ')}`;
  }

  // ==========================================
  // AETERNA ACTIONS
  // ==========================================

  /** SOT step 1: get source hexes with duplicatable tokens */
  private getAeternaSOTSourceTargets(): HexId[] {
    const targets: HexId[] = [];
    for (const [id, hex] of this.state.board) {
      for (const token of hex.tokens) {
        if (token === 'fog' || token === 'ocean') continue;
        const owner = this.state.getTokenOwner(token);
        if (!owner) continue;
        const supply = this.state.getPlayer(owner).supplies[token] ?? 0;
        if (supply <= 0) continue;
        // Check if there's at least 1 valid empty hex within 2 range
        if (this.getAeternaSOTDestTargets(id).length > 0) {
          targets.push(id);
          break; // one per hex is enough
        }
      }
    }
    return targets;
  }

  /** SOT step 2: get destination hexes within 2 range of source */
  getAeternaSOTDestTargets(sourceHex: HexId): HexId[] {
    const targets: HexId[] = [];
    for (const [id] of this.state.board) {
      if (hexDistance(sourceHex, id) <= 2 && this.state.isHexEmpty(id) && !this.state.isOceanHex(id)) {
        targets.push(id);
      }
    }
    return targets;
  }

  /** Execute Aeterna SOT: duplicate token from source to dest */
  executeAeternaSOT(sourceHex: HexId, destHex: HexId) {
    const hex = this.state.getHex(sourceHex);
    // Pick the first duplicatable token on source
    const token = hex.tokens.find(t => {
      if (t === 'fog' || t === 'ocean') return false;
      const owner = this.state.getTokenOwner(t);
      if (!owner) return false;
      return (this.state.getPlayer(owner).supplies[t] ?? 0) > 0;
    });
    if (!token) return;

    const owner = this.state.getTokenOwner(token)!;
    if (this.state.takeFromSupply(owner, token)) {
      this.state.addToken(destHex, token);
    }
    this.state.sotUsed = true;
    this.state.addLog(`Aeterna duplicated ${token} from hex ${sourceHex} to hex ${destHex}.`);

    const winner = checkWinConditions(this.state);
    if (winner) this.state.winner = winner;
  }

  /** Tide's Embrace: place or move ocean tile on empty shore hex */
  private getTidesEmbraceTargets(): HexId[] {
    const aeterna = this.state.getPlayer('aeterna');
    const supply = aeterna.supplies.ocean ?? 0;
    const targets: HexId[] = [];

    if (supply > 0) {
      // Place: empty shore hexes
      for (const [id] of this.state.board) {
        if (isShore(id) && this.state.isHexEmpty(id)) {
          targets.push(id);
        }
      }
    }

    // Move: existing ocean tile hexes (always available as source selection)
    for (const [id, hex] of this.state.board) {
      if (hex.tokens.includes('ocean')) targets.push(id);
    }

    return [...new Set(targets)];
  }

  /** Get destination targets for moving an existing ocean tile */
  getTidesEmbraceMoveDests(sourceHex: HexId): HexId[] {
    const targets: HexId[] = [];
    for (const [id] of this.state.board) {
      if (id === sourceHex) continue;
      if (isShore(id) && this.state.isHexEmpty(id)) {
        targets.push(id);
      }
    }
    return targets;
  }

  executeTidesEmbrace(targets: HexId[]): string {
    const aeterna = this.state.getPlayer('aeterna');

    if (targets.length === 1) {
      // Placing from supply
      if (this.state.takeFromSupply('aeterna', 'ocean')) {
        this.state.addToken(targets[0], 'ocean');
        this.state.addLog(`Aeterna placed Ocean on hex ${targets[0]}.`);
        return `Tide's Embrace — placed Ocean on hex ${targets[0]}`;
      }
    } else if (targets.length === 2) {
      // Moving existing ocean
      this.state.removeToken(targets[0], 'ocean');
      this.state.addToken(targets[1], 'ocean');
      this.state.addLog(`Aeterna moved Ocean from hex ${targets[0]} to hex ${targets[1]}.`);
      return `Tide's Embrace — moved Ocean from hex ${targets[0]} to hex ${targets[1]}`;
    }

    return "Tide's Embrace";
  }

  /** Ash to Lush: place fire (from Fire's supply) or move existing fire */
  private getAshToLushTargets(): HexId[] {
    const fire = this.state.getPlayer('fire');
    const supply = fire.supplies.fire ?? 0;

    if (supply > 0) {
      // Place on empty hexes
      const targets: HexId[] = [];
      for (const [id] of this.state.board) {
        if (this.state.isHexEmpty(id) && !this.state.isOceanHex(id)) {
          targets.push(id);
        }
      }
      return targets;
    } else {
      // Move existing fire tokens (source selection)
      const targets: HexId[] = [];
      for (const [id, hex] of this.state.board) {
        if (hex.tokens.includes('fire')) targets.push(id);
      }
      return targets;
    }
  }

  /** Get destination for moving a fire token */
  getAshToLushMoveDests(sourceHex: HexId): HexId[] {
    const targets: HexId[] = [];
    for (const [id] of this.state.board) {
      if (id === sourceHex) continue;
      if (this.state.isHexEmpty(id) && !this.state.isOceanHex(id)) {
        targets.push(id);
      }
    }
    return targets;
  }

  executeAshToLush(targets: HexId[]): string {
    const fire = this.state.getPlayer('fire');
    const supply = fire.supplies.fire ?? 0;
    const earth = this.state.getPlayer('earth');

    if (supply > 0 && targets.length === 1) {
      if (this.state.takeFromSupply('fire', 'fire')) {
        this.state.addToken(targets[0], 'fire');
      }
      this.state.addLog(`Aeterna placed Fire on hex ${targets[0]}.`);

      // Check if fire was placed on Earth's hex — forced move
      if (targets[0] === earth.hexId) {
        this.handleFireOnEarth();
      }

      const winner = checkWinConditions(this.state);
      if (winner) this.state.winner = winner;

      return `Ash to Lush — placed Fire on hex ${targets[0]}`;
    } else if (targets.length === 2) {
      this.state.removeToken(targets[0], 'fire');
      this.state.addToken(targets[1], 'fire');
      this.state.addLog(`Aeterna moved Fire from hex ${targets[0]} to hex ${targets[1]}.`);

      // Check if fire was moved onto Earth's hex — forced move
      if (targets[1] === earth.hexId) {
        this.handleFireOnEarth();
      }

      const winner = checkWinConditions(this.state);
      if (winner) this.state.winner = winner;

      return `Ash to Lush — moved Fire from hex ${targets[0]} to hex ${targets[1]}`;
    }
    return 'Ash to Lush';
  }

  /** Bark and Bough: place forest (from Earth's supply) or move existing forest */
  private getBarkAndBoughTargets(): HexId[] {
    const earth = this.state.getPlayer('earth');
    const supply = earth.supplies.forest ?? 0;

    if (supply > 0) {
      const targets: HexId[] = [];
      for (const [id] of this.state.board) {
        if (this.state.isHexEmpty(id) && !this.state.isOceanHex(id)) {
          targets.push(id);
        }
      }
      return targets;
    } else {
      const targets: HexId[] = [];
      for (const [id, hex] of this.state.board) {
        if (hex.tokens.includes('forest')) targets.push(id);
      }
      return targets;
    }
  }

  /** Get destination for moving a forest token */
  getBarkAndBoughMoveDests(sourceHex: HexId): HexId[] {
    const targets: HexId[] = [];
    for (const [id] of this.state.board) {
      if (id === sourceHex) continue;
      if (this.state.isHexEmpty(id) && !this.state.isOceanHex(id)) {
        targets.push(id);
      }
    }
    return targets;
  }

  executeBarkAndBough(targets: HexId[]): string {
    const earth = this.state.getPlayer('earth');
    const supply = earth.supplies.forest ?? 0;

    if (supply > 0 && targets.length === 1) {
      if (this.state.takeFromSupply('earth', 'forest')) {
        this.state.addToken(targets[0], 'forest');
      }
      this.state.addLog(`Aeterna placed Forest on hex ${targets[0]}.`);

      const winner = checkWinConditions(this.state);
      if (winner) this.state.winner = winner;

      return `Bark and Bough — placed Forest on hex ${targets[0]}`;
    } else if (targets.length === 2) {
      this.state.removeToken(targets[0], 'forest');
      this.state.addToken(targets[1], 'forest');
      this.state.addLog(`Aeterna moved Forest from hex ${targets[0]} to hex ${targets[1]}.`);

      const winner = checkWinConditions(this.state);
      if (winner) this.state.winner = winner;

      return `Bark and Bough — moved Forest from hex ${targets[0]} to hex ${targets[1]}`;
    }
    return 'Bark and Bough';
  }

  /** Aeterna's Favor: get elementals that have a blocked action */
  getAeternasFavorTargets(): { type: ElementalType; blockedAction: ActionId }[] {
    const results: { type: ElementalType; blockedAction: ActionId }[] = [];
    for (const type of ['earth', 'water', 'fire'] as ElementalType[]) {
      const player = this.state.getPlayer(type);
      if (player.actionMarker) {
        results.push({ type, blockedAction: player.actionMarker });
      }
    }
    return results;
  }

  executeAeternasFavor(targetType: ElementalType): string {
    const player = this.state.getPlayer(targetType);
    const action = player.actionMarker;
    player.actionMarker = null;
    this.state.addLog(`Aeterna's Favor — removed ${action} cooldown from ${targetType}.`);
    return `Aeterna's Favor — freed ${targetType}'s ${action}`;
  }

  // ==========================================
  // AIR ACTIONS (2v2 variant)
  // ==========================================
  // Aethora has two meeples. Actions add the second one; at the start of Air's
  // turn all but one are removed. Air never blocks other players' movement.

  /** Air cannot move onto Forests (or ocean tiles). */
  canAirEnter(hexId: HexId): boolean {
    const hex = this.state.getHex(hexId);
    if (hex.tokens.includes('forest')) return false;
    if (hex.tokens.includes('ocean')) return false;
    return true;
  }

  /** Hexes a meeple on `from` can reach within `range` (includes staying put). Fog stops movement. */
  getAirMoveTargets(from: HexId, range: number): HexId[] {
    return [from, ...getReachableHexes(
      from, range,
      (h) => this.canAirEnter(h),
      (h) => !this.state.hasToken(h, 'fog'),
    )];
  }

  /** Gale-force Wind: up to 4 hexes in a line in the direction of the wind. */
  private getGaleForceTargets(): HexId[] {
    const targets: HexId[] = [];
    for (const h of getHexesInDirection(this.state.airHexes[0], this.state.windDir, 4)) {
      if (!this.canAirEnter(h)) break;
      targets.push(h);
      if (this.state.hasToken(h, 'fog')) break; // Fog stops movement
    }
    return targets;
  }

  /** Change Bearing: a Fog may stay or move up to 2 hexes in the direction of the wind. */
  getFogWindTargets(fogHex: HexId): HexId[] {
    return [fogHex, ...getHexesInDirection(fogHex, this.state.windDir, 2)];
  }

  private canPlaceFireToken(hexId: HexId): boolean {
    const hex = this.state.getHex(hexId);
    return hex.tokens.filter(t => t !== 'fog').length === 0 && !hex.stoneMinion;
  }

  /** SOT option: hexes directly downwind of an existing Fire token where a new Fire can be placed. */
  getAirSpreadTargets(): HexId[] {
    if ((this.state.getPlayer('fire').supplies.fire ?? 0) <= 0) return [];
    const targets = new Set<HexId>();
    for (const [id, hex] of this.state.board) {
      if (!hex.tokens.includes('fire')) continue;
      const downwind = getHexesInDirection(id, this.state.windDir, 1)[0];
      if (downwind !== undefined && this.canPlaceFireToken(downwind)) targets.add(downwind);
    }
    return [...targets];
  }

  private executeAirSpread(targetHex: HexId) {
    if (!this.state.takeFromSupply('fire', 'fire')) return;
    this.state.addToken(targetHex, 'fire');
    if (targetHex === this.state.getPlayer('earth').hexId) {
      this.handleFireOnEarth();
    }
    this.state.addLog(`Air start-of-turn: the wind spread Fire to hex ${targetHex}.`);
  }

  /** SOT option: move the compass. */
  setWindDirection(dir: number) {
    this.state.windDir = dir;
    this.state.sotUsed = true;
    this.state.addLog(`Air start-of-turn: moved the compass. Wind now blows ${WIND_DIRECTIONS[dir].name}.`);
  }

  /** Start of Air's turn: remove all meeples but the one on `keepHex`. */
  removeAirMeeple(keepHex: HexId) {
    this.state.setAirHexes([keepHex]);
  }

  /**
   * "If you move on Fire, place a Fire under you at the end of your movement."
   * True if a meeple moving from `from` to `dest` within `range` steps can do so
   * along a path that touches a Fire token (the starting hex counts).
   */
  private airMoveTouchesFire(from: HexId, dest: HexId, range: number): boolean {
    if (from === dest) return false;
    const startTouched = this.state.hasToken(from, 'fire');
    const seen = new Set<string>([`${from}:${startTouched}`]);
    let frontier: [HexId, boolean][] = [[from, startTouched]];
    for (let step = 0; step < range; step++) {
      const next: [HexId, boolean][] = [];
      for (const [h, touched] of frontier) {
        if (h !== from && this.state.hasToken(h, 'fog')) continue; // Fog stops movement
        for (const n of getNeighbors(h)) {
          if (!this.canAirEnter(n)) continue;
          const nTouched = touched || this.state.hasToken(n, 'fire');
          const key = `${n}:${nTouched}`;
          if (seen.has(key)) continue;
          seen.add(key);
          if (n === dest && nTouched) return true;
          next.push([n, nTouched]);
        }
      }
      frontier = next;
    }
    return false;
  }

  /** Place a Fire token (from Fire's supply) under an Air meeple. Returns true if placed. */
  private placeAirTrail(hexId: HexId): boolean {
    if (!this.canPlaceFireToken(hexId)) return false;
    if (!this.state.takeFromSupply('fire', 'fire')) return false;
    this.state.addToken(hexId, 'fire');
    if (hexId === this.state.getPlayer('earth').hexId) {
      this.handleFireOnEarth();
    }
    return true;
  }

  private executeWindShear(dest1: HexId, dest2: HexId): string {
    const start = this.state.airHexes[0];
    const trail1 = this.airMoveTouchesFire(start, dest1, 3);
    const trail2 = this.airMoveTouchesFire(start, dest2, 3);
    this.state.setAirHexes([dest1, dest2]);

    // Both meeples walking into a player blows that player downwind (before any Fire is placed)
    const pushMsg = this.resolveAirPush();

    const placed: HexId[] = [];
    if (trail1 && this.placeAirTrail(dest1)) placed.push(dest1);
    if (trail2 && dest2 !== dest1 && this.placeAirTrail(dest2)) placed.push(dest2);

    return `Wind Shear — meeples moved to hex ${dest1} and hex ${dest2}${pushMsg}${placed.length ? `. Placed Fire on ${placed.join(', ')}` : ''}`;
  }

  private executeTempestBarrier(targetHex: HexId): string {
    const start = this.state.airHexes[0];
    const trail = this.airMoveTouchesFire(start, targetHex, 1);
    this.state.setAirHexes([targetHex]);
    const placed = trail && this.placeAirTrail(targetHex);
    this.state.tempestBarrier = true;
    return `Tempest Barrier — ${targetHex === start ? 'stayed' : `moved to hex ${targetHex}`}${placed ? ', placed Fire' : ''}. Water and Earth cannot enter hex ${targetHex}`;
  }

  private executeGaleForce(targetHex: HexId): string {
    const start = this.state.airHexes[0];
    const line = getHexesInDirection(start, this.state.windDir, 4);
    const path = line.slice(0, line.indexOf(targetHex) + 1);
    const trail = this.state.hasToken(start, 'fire') || path.some(h => this.state.hasToken(h, 'fire'));
    // The new meeple stays behind; the other rides the wind
    this.state.setAirHexes([targetHex, start]);
    const placed = trail && this.placeAirTrail(targetHex);
    return `Gale-force Wind — a meeple rode the wind from hex ${start} to hex ${targetHex}${placed ? ', placed Fire' : ''}`;
  }

  /** If both Air meeples stand on a player's hex, that player is moved 1 hex in the direction of the wind. */
  private resolveAirPush(): string {
    this.lastAirPush = null;
    const [a, b] = this.state.airHexes;
    if (b === undefined || a !== b) return '';
    const el = this.state.getHex(a).elemental;
    if (el !== 'earth' && el !== 'water' && el !== 'fire') return '';
    const to = this.pushElemental(el);
    return to !== null ? `. Blew ${el} to hex ${to}` : '';
  }

  /** Hex an elemental would be blown to (1 hex downwind), or null if it cannot legally land there. */
  getPushTarget(type: ElementalType): HexId | null {
    const from = this.state.getPlayer(type).hexId;
    const to = getHexesInDirection(from, this.state.windDir, 1)[0];
    if (to === undefined) return null;
    const ok = type === 'earth' ? this.canEarthEnd(to)
      : type === 'water' ? this.canWaterEnter(to)
      : type === 'fire' ? this.canFireEnd(to)
      : false;
    return ok ? to : null;
  }

  /** Blow an elemental 1 hex downwind, applying its landing conversion. Returns the new hex, or null. */
  pushElemental(type: ElementalType): HexId | null {
    const to = this.getPushTarget(type);
    if (to === null) return null;
    const from = this.state.getPlayer(type).hexId;
    if (type === 'earth') this.handleEarthConversion(to);
    if (type === 'water') this.handleWaterConversion(to);
    if (type === 'fire') this.handleFireConversion(to);
    this.state.setElementalOnHex(to, type);
    this.lastAirPush = { type, from, to };
    return to;
  }

  /**
   * "If a player moves through you, push the player in the direction of the wind (if willing)."
   * Returns the hex the current player may ride the wind to after ending a move on an Air meeple, or null.
   */
  getWindRideTarget(): HexId | null {
    if (!this.state.isTeams) return null;
    const type = this.state.currentPlayer;
    if (type !== 'earth' && type !== 'water' && type !== 'fire') return null;
    const hexId = this.state.getPlayer(type).hexId;
    if (!this.state.isAirHex(hexId) || hexId === this.state.turnStartHex) return null;
    return this.getPushTarget(type);
  }

  // ==========================================
  // SPECIAL ABILITY EXECUTION
  // ==========================================

  /**
   * Landing hexes for the movement Special cards. Movement may pass over terrain and
   * other Elementals, but must end on a hex the mover may normally stand on.
   * Fog stops movement, except for Water. Moving onto an enemy Elemental is a capture.
   */
  getSpecialMoveTargets(cardId: string): HexId[] {
    const type = this.state.currentPlayer;
    const from = this.state.getPlayer(type).hexId;
    const fogStops = type !== 'water';
    const candidates = new Set<HexId>();

    if (cardId === 'move-2-ignore') {
      const visited = new Set<HexId>([from]);
      let frontier: HexId[] = [from];
      for (let step = 0; step < 2; step++) {
        const next: HexId[] = [];
        for (const h of frontier) {
          if (h !== from && fogStops && this.state.hasToken(h, 'fog')) continue;
          for (const n of getNeighbors(h)) {
            if (visited.has(n) || this.state.isOceanHex(n)) continue;
            visited.add(n);
            candidates.add(n);
            next.push(n);
          }
        }
        frontier = next;
      }
    } else if (cardId === 'move-3-line') {
      for (const { hexes } of getLineHexes(from, 3)) {
        for (const h of hexes) {
          if (this.state.isOceanHex(h)) break;
          candidates.add(h);
          if (fogStops && this.state.hasToken(h, 'fog')) break;
        }
      }
    } else if (cardId === 'teleport-shore') {
      for (const id of this.state.board.keys()) {
        if (isShore(id) && this.state.isHexEmpty(id) && !this.state.isOceanHex(id)) candidates.add(id);
      }
    }

    return [...candidates].filter(h => this.canStandOn(type, h) && this.canSpecialLand(type, h));
  }

  /** Can this Elemental end a move on the hex? (Enemy Elementals are fine: that is a capture.) */
  canStandOn(type: ElementalType, hexId: HexId): boolean {
    switch (type) {
      case 'earth': return this.canEarthEnd(hexId);
      case 'water': return this.canWaterEnter(hexId);
      case 'fire': return this.canFireEnd(hexId);
      case 'air': return this.canAirEnter(hexId);
      default: return false;
    }
  }

  /** Landing effects when an Elemental arrives on a hex by a Special card (same as a normal move). */
  applyLandingEffects(type: ElementalType, hexId: HexId) {
    if (type === 'earth') this.handleEarthConversion(hexId);
    if (type === 'water') this.handleWaterConversion(hexId);
    if (type === 'fire') this.handleFireConversion(hexId);
  }

  executeSpecialAbility(): string {
    const card = this.state.specialDeck.useActiveCard();
    if (!card) return 'No special ability card available';

    // The UI will need to handle each card type's specific interaction
    // For now, return the card info so the UI can prompt accordingly
    return `Used Special Ability: ${card.name}`;
  }

  // ==========================================
  // HELPERS
  // ==========================================

  private canEarthEnter(hexId: HexId): boolean {
    const hex = this.state.getHex(hexId);
    if (hex.tokens.includes('ocean')) return false;
    if (hex.tokens.includes('fire')) return false;
    if (this.state.barrierBlocks(hexId)) return false;
    // Mountains and stone minion can be entered (passed through) but not ended on
    return true;
  }

  private canEarthPassThrough(hexId: HexId): boolean {
    const hex = this.state.getHex(hexId);
    if (hex.tokens.includes('ocean')) return false;
    if (hex.tokens.includes('fire')) return false;
    if (this.state.barrierBlocks(hexId)) return false;
    // Can pass through mountains and stone minion (but can't end on them)
    // Fog stops movement
    if (hex.tokens.includes('fog') && !hex.elemental) return false;
    return true;
  }

  /** Check if Earth can END on a hex (not mountains, not stone minion, not fire) */
  private canEarthEnd(hexId: HexId): boolean {
    const hex = this.state.getHex(hexId);
    if (hex.tokens.includes('ocean')) return false;
    if (hex.tokens.includes('fire')) return false;
    if (hex.tokens.includes('mountain')) return false;
    if (hex.stoneMinion) return false;
    if (this.state.barrierBlocks(hexId)) return false;
    // 2v2: teammates cannot share a hex
    if (this.state.isTeams && this.state.getPlayer('water').hexId === hexId) return false;
    return true;
  }

  private canWaterEnter(hexId: HexId): boolean {
    const hex = this.state.getHex(hexId);
    if (hex.tokens.includes('ocean')) return false;
    if (hex.tokens.includes('mountain')) return false;
    if (hex.stoneMinion) return false;
    if (this.teamBlocksWater(hexId)) return false;
    return true;
  }

  /** 2v2 only: Tempest Barrier, or teammate Earth already on the hex. */
  private teamBlocksWater(hexId: HexId): boolean {
    if (!this.state.isTeams) return false;
    if (this.state.barrierBlocks(hexId)) return true;
    return this.state.getPlayer('earth').hexId === hexId;
  }

  /** Extra landing restrictions for Special card movement in the 2v2 variant. */
  canSpecialLand(type: ElementalType, hexId: HexId): boolean {
    if (!this.state.isTeams) return true;
    if (type === 'air') return this.canAirEnter(hexId);
    if (type === 'earth' || type === 'water') {
      if (this.state.barrierBlocks(hexId)) return false;
      const mate = type === 'earth' ? 'water' : 'earth';
      if (this.state.getPlayer(mate).hexId === hexId) return false;
    }
    return true;
  }

  private canFireEnd(hexId: HexId): boolean {
    const hex = this.state.getHex(hexId);
    if (hex.tokens.includes('ocean')) return false;
    if (hex.tokens.includes('mountain')) return false;
    if (hex.tokens.includes('lake')) return false;
    if (hex.stoneMinion) return false;
    return true;
  }

  private getFireMovementBonus(): number {
    const fire = this.state.getPlayer('fire');
    return (fire.supplies.fire ?? 0) <= 4 ? 1 : 0;
  }

  /** Earth landing on Lake -> convert to Forest */
  handleEarthConversion(hexId: HexId) {
    if (this.state.hasToken(hexId, 'lake')) {
      this.state.destroyToken(hexId, 'lake');
      if (this.state.takeFromSupply('earth', 'forest')) {
        this.state.addToken(hexId, 'forest');
      }
    }
  }

  /** Water landing on Fire -> convert to Lake */
  private handleWaterConversion(hexId: HexId) {
    if (this.state.hasToken(hexId, 'fire')) {
      this.state.destroyToken(hexId, 'fire');
      if (this.state.takeFromSupply('water', 'lake')) {
        this.state.addToken(hexId, 'lake');

        // Auto-deploy fog when last lake is placed
        const water = this.state.getPlayer('water');
        if ((water.supplies.lake ?? 0) === 0 && (water.supplies.fog ?? 0) > 0) {
          if (this.state.takeFromSupply('water', 'fog')) {
            this.state.addToken(hexId, 'fog');
          }
        }
      }
    }
  }

  /** Fire landing on Forest -> convert to Fire token */
  private handleFireConversion(hexId: HexId) {
    if (this.state.hasToken(hexId, 'forest')) {
      this.state.destroyToken(hexId, 'forest');
      if (this.state.takeFromSupply('fire', 'fire')) {
        this.state.addToken(hexId, 'fire');
      }
    }
  }

  /** When Fire places fire on Earth's hex, Earth must move 1 space */
  handleFireOnEarth() {
    const earth = this.state.getPlayer('earth');
    const neighbors = getNeighbors(earth.hexId);
    const validMoves = neighbors.filter(n => this.canEarthEnd(n));

    if (validMoves.length === 0) {
      this.state.winner = 'fire';
      this.state.addLog('Earth is trapped! Fire wins!');
    } else {
      this.state.pendingForcedMove = { player: 'earth', validTargets: validMoves };
    }
  }

  /** When Fire lands on a lake hex (e.g. via Swap Places), Fire must move off */
  handleLakeOnFire() {
    const fire = this.state.getPlayer('fire');
    const neighbors = getNeighbors(fire.hexId);
    const validMoves = neighbors.filter(n => this.canFireEnd(n));

    if (validMoves.length === 0) {
      this.state.winner = 'water';
      this.state.addLog('Fire is trapped on a lake! Water wins!');
    } else {
      this.state.pendingForcedMove = { player: 'fire', validTargets: validMoves };
    }
  }

  /** Execute the forced move after the displaced player chooses */
  executeForcedMove(targetHex: HexId) {
    const fm = this.state.pendingForcedMove;
    if (!fm) return;
    if (fm.player === 'earth') {
      this.handleEarthConversion(targetHex);
    }
    this.state.setElementalOnHex(targetHex, fm.player);
    this.state.addLog(`${fm.player === 'earth' ? 'Earth' : 'Fire'} forced to move to hex ${targetHex}.`);
    this.state.pendingForcedMove = null;
  }

  /** Get all hexes that have fog tokens */
  getFogTokenHexes(): HexId[] {
    const hexes: HexId[] = [];
    for (const [id, hex] of this.state.board) {
      if (hex.tokens.includes('fog')) hexes.push(id);
    }
    return hexes;
  }

  /** Get valid movement targets for a fog token */
  getFogMoveTargets(fogHex: HexId, range: number): HexId[] {
    const targets: HexId[] = [fogHex]; // Can stay in place (skip)
    const visited = new Set<HexId>([fogHex]);
    const queue: [HexId, number][] = [[fogHex, 0]];

    while (queue.length > 0) {
      const [current, dist] = queue.shift()!;
      if (dist >= range) continue;
      for (const n of getNeighbors(current)) {
        if (visited.has(n)) continue;
        visited.add(n);
        targets.push(n);
        queue.push([n, dist + 1]);
      }
    }
    return targets;
  }

  /** Move a fog token from one hex to another */
  moveFog(fromHex: HexId, toHex: HexId) {
    if (fromHex === toHex) return; // Skip
    this.state.removeToken(fromHex, 'fog');
    this.state.addToken(toHex, 'fog');
    this.state.addLog(`Fog moved from hex ${fromHex} to hex ${toHex}.`);
  }

  /** Check if current player can execute any action at all */
  canAct(): boolean {
    const player = this.state.getPlayer(this.state.currentPlayer);
    const actions = ['uproot', 'raise-mountain', 'landslide', 'sprout', 'special'] as ActionId[];
    // At least one non-blocked action must have valid targets
    for (const a of actions) {
      if (a === player.actionMarker) continue;
      const targets = this.getValidTargets(a);
      if (targets.length > 0 || a === 'special') return true;
    }
    return false;
  }
}
