// ========================================
// Aeterna Game State
// ========================================

import type { ElementalType, HexId, HexState, PlayerState, Phase, ActionId, GameEvent, TokenType, GameMode } from './types';
import { ALL_HEX_IDS, getNeighbors } from './HexGrid';
import { SpecialAbilityDeck } from './SpecialAbilityDeck';

export class GameState {
  board: Map<HexId, HexState> = new Map();
  players: Map<ElementalType, PlayerState> = new Map();
  turnOrder: ElementalType[] = ['earth', 'water', 'fire'];
  playerCount = 3;
  currentPlayerIndex = 0;
  turnNumber = 1;
  phase: Phase = 'START_OF_TURN';
  specialDeck: SpecialAbilityDeck;
  log: GameEvent[] = [];
  winner: ElementalType | null = null;
  localPlayer: ElementalType | null = null; // null = hotseat

  // Pending action state (for multi-step execution)
  pendingAction: ActionId | null = null;
  pendingSteps: any[] = []; // action-specific pending data
  stepInstruction = ''; // instruction text shown during EXECUTING phase
  sotUsed = false; // start-of-turn ability used this turn
  pendingForcedMove: { player: ElementalType; validTargets: HexId[] } | null = null;
  pendingFogMove = false; // true when Water moved (not teleported) and fogs need moving

  // --- 2v2 variant (Water + Earth vs Fire + Air) ---
  mode: GameMode = 'standard';
  /** Hexes holding Aethora's meeples (1, or 2 after Wind Shear / Gale-force Wind). Air is not stored in HexState.elemental. */
  airHexes: HexId[] = [];
  /** Compass: index into WIND_DIRECTIONS. */
  windDir = 3;
  /** Tempest Barrier: Water and Earth cannot enter Air's hexes until Air's next turn. */
  tempestBarrier = false;
  /** Hex the current player's elemental occupied when their turn began. */
  turnStartHex: HexId | null = null;

  constructor(playerCount = 3, mode: GameMode = 'standard') {
    this.mode = mode;
    this.playerCount = mode === 'teams' ? 4 : playerCount;
    if (mode === 'teams') {
      // Teams alternate turns
      this.turnOrder = ['earth', 'fire', 'water', 'air'];
    } else if (playerCount === 4) {
      this.turnOrder = ['earth', 'water', 'fire', 'aeterna'];
    }
    this.specialDeck = new SpecialAbilityDeck(this.is4Player);
    this.initBoard();
    this.setupScenario1();
    this.turnStartHex = this.getPlayer(this.currentPlayer).hexId;
  }

  /** 4-player free-for-all with Aeterna (not the 2v2 variant). */
  get is4Player(): boolean {
    return this.playerCount === 4 && this.mode !== 'teams';
  }

  get isTeams(): boolean {
    return this.mode === 'teams';
  }

  private initBoard() {
    for (const id of ALL_HEX_IDS) {
      this.board.set(id, { tokens: [] });
    }
  }

  private setupScenario1() {
    // Earth / Kaijom
    this.players.set('earth', {
      type: 'earth',
      hexId: 32,
      actionMarker: null,
      supplies: { mountain: 3, forest: 3 },
    });
    this.setElementalOnHex(32, 'earth');

    // Water / Nitsuji
    this.players.set('water', {
      type: 'water',
      hexId: 2,
      actionMarker: null,
      supplies: { lake: 4, fog: 1 },
    });
    this.setElementalOnHex(2, 'water');

    // Fire / Krakatoa
    this.players.set('fire', {
      type: 'fire',
      hexId: 36,
      actionMarker: null,
      supplies: { fire: 10 }, // 11 Fire tokens in total: 1 starts on the board
    });
    this.setElementalOnHex(36, 'fire');

    // Board tokens
    this.addToken(22, 'mountain');   // Mountain on hex 22
    this.addToken(9, 'lake');        // Lake on hex 9
    this.addToken(9, 'fog');         // Fog on hex 9 (stacked with lake)
    this.addToken(24, 'fire');       // Fire on hex 24
    this.setStoneMinion(19);         // Stone Minion on hex 19

    // Aeterna (4-player only)
    if (this.is4Player) {
      this.players.set('aeterna', {
        type: 'aeterna',
        hexId: 0 as HexId, // off-board
        actionMarker: null,
        supplies: { ocean: 2 },
      });
    }

    // Air / Aethora (2v2 only). Air does not block hexes, so it lives in airHexes rather than HexState.elemental.
    if (this.isTeams) {
      this.players.set('air', {
        type: 'air',
        hexId: 12,
        actionMarker: null,
        supplies: {},
      });
      this.airHexes = [12];
      this.windDir = 3; // South-West
    }

    this.addLog(`Game started. Scenario 1. ${this.is4Player ? '4-player mode.' : ''}${this.isTeams ? '2v2: Water + Earth vs Fire + Air.' : ''}`);
  }

  get currentPlayer(): ElementalType {
    return this.turnOrder[this.currentPlayerIndex];
  }

  getPlayer(type: ElementalType): PlayerState {
    return this.players.get(type)!;
  }

  getHex(id: HexId): HexState {
    return this.board.get(id)!;
  }

  // --- Board manipulation ---

  setElementalOnHex(hexId: HexId, type: ElementalType) {
    if (type === 'air') {
      // Moves Air's primary meeple; Air never occupies HexState.elemental
      this.setAirHexes([hexId, ...this.airHexes.slice(1)]);
      return;
    }
    // Clear old position
    for (const [id, hex] of this.board) {
      if (hex.elemental === type) {
        hex.elemental = undefined;
      }
    }
    this.getHex(hexId).elemental = type;
    this.getPlayer(type).hexId = hexId;
  }

  /** Set the hexes of Aethora's meeples (1 or 2). */
  setAirHexes(hexes: HexId[]) {
    this.airHexes = [...hexes];
    const air = this.players.get('air');
    if (air && hexes.length > 0) air.hexId = hexes[0];
  }

  isAirHex(hexId: HexId): boolean {
    return this.airHexes.includes(hexId);
  }

  /** Tempest Barrier: true if Water and Earth are currently barred from this hex. */
  barrierBlocks(hexId: HexId): boolean {
    return this.isTeams && this.tempestBarrier && this.airHexes.includes(hexId);
  }

  setStoneMinion(hexId: HexId) {
    // Clear old position
    for (const hex of this.board.values()) {
      hex.stoneMinion = false;
    }
    this.getHex(hexId).stoneMinion = true;
  }

  getStoneMinionHex(): HexId | null {
    for (const [id, hex] of this.board) {
      if (hex.stoneMinion) return id;
    }
    return null;
  }

  addToken(hexId: HexId, token: TokenType) {
    this.getHex(hexId).tokens.push(token);
  }

  removeToken(hexId: HexId, token: TokenType): boolean {
    const hex = this.getHex(hexId);
    const idx = hex.tokens.indexOf(token);
    if (idx === -1) return false;
    hex.tokens.splice(idx, 1);
    return true;
  }

  hasToken(hexId: HexId, token: TokenType): boolean {
    return this.getHex(hexId).tokens.includes(token);
  }

  isHexEmpty(hexId: HexId): boolean {
    const hex = this.getHex(hexId);
    // Fog doesn't count as blocking; ocean tiles block completely
    const nonFogTokens = hex.tokens.filter(t => t !== 'fog');
    return nonFogTokens.length === 0 && !hex.elemental && !hex.stoneMinion;
  }

  /** Check if hex has an ocean tile (completely out of bounds) */
  isOceanHex(hexId: HexId): boolean {
    return this.hasToken(hexId, 'ocean');
  }

  /** Count tokens of a type on the board */
  countTokensOnBoard(token: TokenType): number {
    let count = 0;
    for (const hex of this.board.values()) {
      count += hex.tokens.filter(t => t === token).length;
    }
    return count;
  }

  /** Return a token to its owner's supply */
  returnTokenToSupply(token: TokenType) {
    const owner = this.getTokenOwner(token);
    if (owner) {
      const player = this.getPlayer(owner);
      const key = token === 'fire' ? 'fire' : token;
      player.supplies[key] = (player.supplies[key] ?? 0) + 1;
    }
  }

  getTokenOwner(token: TokenType): ElementalType | null {
    switch (token) {
      case 'mountain': case 'forest': return 'earth';
      case 'lake': case 'fog': return 'water';
      case 'fire': return 'fire';
      case 'ocean': return 'aeterna';
    }
  }

  /** Get elemental power level for Aeterna's balance tracking (capped at 5) */
  getElementalPower(type: ElementalType): number {
    let count: number;
    switch (type) {
      case 'earth': count = this.countTokensOnBoard('mountain') + this.countTokensOnBoard('forest'); break;
      case 'water': count = this.countTokensOnBoard('lake'); break;
      case 'fire': count = this.countTokensOnBoard('fire'); break;
      default: return 0;
    }
    return Math.min(count, 5);
  }

  /** Remove a token from a hex and return it to supply */
  destroyToken(hexId: HexId, token: TokenType) {
    if (this.removeToken(hexId, token)) {
      this.returnTokenToSupply(token);
    }
  }

  /** Take a token from supply. Returns false if supply is empty. */
  takeFromSupply(player: ElementalType, token: string): boolean {
    const p = this.getPlayer(player);
    if ((p.supplies[token] ?? 0) <= 0) return false;
    p.supplies[token]--;
    return true;
  }

  // --- Turn management ---

  advanceTurn() {
    this.currentPlayerIndex = (this.currentPlayerIndex + 1) % this.turnOrder.length;
    if (this.currentPlayerIndex === 0) {
      this.turnNumber++;
    }
    this.phase = 'START_OF_TURN';
    this.pendingAction = null;
    this.pendingSteps = [];
    this.sotUsed = false;
    this.pendingForcedMove = null;
    this.pendingFogMove = false;
    // Tempest Barrier lasts until Air's next turn
    if (this.currentPlayer === 'air') this.tempestBarrier = false;
    this.turnStartHex = this.getPlayer(this.currentPlayer).hexId;
  }

  addLog(description: string) {
    this.log.push({
      turn: this.turnNumber,
      player: this.currentPlayer,
      action: this.pendingAction ?? '',
      description,
    });
  }

  // --- Serialization ---

  static toJSON(state: GameState): any {
    return {
      board: Array.from(state.board.entries()).map(([id, hex]) => [id, {
        tokens: [...hex.tokens],
        elemental: hex.elemental,
        stoneMinion: hex.stoneMinion,
      }]),
      players: Array.from(state.players.entries()).map(([type, p]) => [type, {
        ...p,
        supplies: { ...p.supplies },
      }]),
      turnOrder: [...state.turnOrder],
      playerCount: state.playerCount,
      currentPlayerIndex: state.currentPlayerIndex,
      turnNumber: state.turnNumber,
      phase: state.phase,
      specialDeck: {
        deck: state.specialDeck.deck.map(c => ({ ...c })),
        discard: state.specialDeck.discard.map(c => ({ ...c })),
      },
      log: [...state.log],
      winner: state.winner,
      pendingAction: state.pendingAction,
      pendingSteps: [...state.pendingSteps],
      stepInstruction: state.stepInstruction,
      sotUsed: state.sotUsed,
      pendingForcedMove: state.pendingForcedMove,
      pendingFogMove: state.pendingFogMove,
      mode: state.mode,
      airHexes: [...state.airHexes],
      windDir: state.windDir,
      tempestBarrier: state.tempestBarrier,
      turnStartHex: state.turnStartHex,
    };
  }

  static fromJSON(data: any): GameState {
    const gs = Object.create(GameState.prototype) as GameState;
    gs.board = new Map(data.board.map(([id, hex]: [number, any]) => [id, {
      tokens: [...hex.tokens],
      elemental: hex.elemental,
      stoneMinion: hex.stoneMinion,
    }]));
    gs.players = new Map(data.players.map(([type, p]: [string, any]) => [type, {
      ...p,
      supplies: { ...p.supplies },
    }]));
    gs.turnOrder = [...data.turnOrder];
    gs.playerCount = data.playerCount ?? 3;
    gs.currentPlayerIndex = data.currentPlayerIndex;
    gs.turnNumber = data.turnNumber;
    gs.phase = data.phase;
    gs.mode = data.mode ?? 'standard';
    gs.airHexes = [...(data.airHexes || [])];
    gs.windDir = data.windDir ?? 3;
    gs.tempestBarrier = data.tempestBarrier || false;
    gs.turnStartHex = data.turnStartHex ?? null;
    gs.specialDeck = new SpecialAbilityDeck(gs.is4Player);
    gs.specialDeck.deck = data.specialDeck.deck.map((c: any) => ({ ...c }));
    gs.specialDeck.discard = data.specialDeck.discard.map((c: any) => ({ ...c }));
    gs.log = [...data.log];
    gs.winner = data.winner;
    gs.pendingAction = data.pendingAction;
    gs.pendingSteps = [...(data.pendingSteps || [])];
    gs.stepInstruction = data.stepInstruction || '';
    gs.sotUsed = data.sotUsed || false;
    gs.pendingForcedMove = data.pendingForcedMove || null;
    gs.pendingFogMove = data.pendingFogMove || false;
    gs.localPlayer = null;
    return gs;
  }

  /** Deep clone for undo/preview */
  clone(): GameState {
    const gs = new GameState();
    // Copy board
    gs.board = new Map();
    for (const [id, hex] of this.board) {
      gs.board.set(id, {
        tokens: [...hex.tokens],
        elemental: hex.elemental,
        stoneMinion: hex.stoneMinion,
      });
    }
    // Copy players
    gs.players = new Map();
    for (const [type, p] of this.players) {
      gs.players.set(type, {
        ...p,
        supplies: { ...p.supplies },
      });
    }
    gs.turnOrder = [...this.turnOrder];
    gs.playerCount = this.playerCount;
    gs.currentPlayerIndex = this.currentPlayerIndex;
    gs.turnNumber = this.turnNumber;
    gs.phase = this.phase;
    gs.specialDeck = this.specialDeck.clone();
    gs.log = [...this.log];
    gs.winner = this.winner;
    gs.pendingAction = this.pendingAction;
    gs.pendingSteps = [...this.pendingSteps];
    gs.sotUsed = this.sotUsed;
    gs.pendingForcedMove = this.pendingForcedMove ? { ...this.pendingForcedMove, validTargets: [...this.pendingForcedMove.validTargets] } : null;
    gs.pendingFogMove = this.pendingFogMove;
    gs.mode = this.mode;
    gs.airHexes = [...this.airHexes];
    gs.windDir = this.windDir;
    gs.tempestBarrier = this.tempestBarrier;
    gs.turnStartHex = this.turnStartHex;
    gs.localPlayer = this.localPlayer;
    return gs;
  }
}
