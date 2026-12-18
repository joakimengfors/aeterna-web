// ========================================
// Precomputed board tables for the fast engine
// ========================================
// Built once from src/game/HexGrid.ts so the geometry can never drift from the app.
// Hex ids are 1..41; index 0 is unused.

import { ALL_HEX_IDS, getNeighbors, getLineHexes, hexDistance, isShore, getHexesInDirection } from '../../src/game/HexGrid';

export const N_HEX = 41;

/** NEI[h] = neighbors of h, in HexGrid order. */
export const NEI: number[][] = [[]];
/** LINE[h][d] = hexes in direction d from h (HexGrid's 6 axial directions, up to the board edge). */
export const LINE: number[][][] = [[]];
/** DIST[a * 42 + b] = hex distance. */
export const DIST = new Int8Array(42 * 42);
export const SHORE = new Uint8Array(42);
/** WIND[h][d] = hexes downwind of h for wind direction d (2v2 compass order), up to the board edge. */
export const WIND: number[][][] = [[]];

for (const h of ALL_HEX_IDS) {
  NEI[h] = getNeighbors(h);
  // getLineHexes skips empty directions; keep the 6-slot layout by rebuilding with a large range
  LINE[h] = getLineHexes(h, 10).map(l => l.hexes);
  SHORE[h] = isShore(h) ? 1 : 0;
  WIND[h] = [0, 1, 2, 3, 4, 5].map(d => getHexesInDirection(h, d, 10));
  for (const b of ALL_HEX_IDS) DIST[h * 42 + b] = hexDistance(h, b);
}

/** getLineHexes(from, range) equivalent: non-empty lines, each cut to `range`. */
export function lines(from: number, range: number): number[][] {
  const out: number[][] = [];
  for (const l of LINE[from]) if (l.length > 0) out.push(range >= l.length ? l : l.slice(0, range));
  return out;
}

export const dist = (a: number, b: number) => DIST[a * 42 + b];
