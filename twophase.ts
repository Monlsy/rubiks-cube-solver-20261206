// Herbert Kociemba's two-phase algorithm, implemented from scratch for this
// entry. No code is taken from any existing solver.
//
// Phase 1 drives the cube into the subgroup G1 (corners and edges oriented,
// the four middle-slice edges in the slice) using all 18 moves, tracked by
// three coordinates: corner twist (3^7 = 2187), edge flip (2^11 = 2048) and
// the slice-edge positions (C(12,4) = 495). Phase 2 solves inside G1 with
// the 10 moves that stay there (U/D quarter and half turns, R/L/F/B half
// turns), tracked by corner permutation (8! = 40320), the permutation of the
// eight U/D edges (8! = 40320) and the permutation of the four slice edges
// (4! = 24). Each coordinate has a move table and a pruning table built by
// breadth-first search at start-up, so the search is a deterministic
// depth-first search bounded by a node budget, never by the clock: two runs
// of the program write byte-identical answers.
//
// The search enumerates phase-1 solutions of increasing depth; for each one
// it runs a phase-2 search that only accepts a solution strictly shorter
// than the best total found so far, and keeps the shortest overall.

import { BASIC, Cube } from './cube.ts';

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const POW3 = [1, 3, 9, 27, 81, 243, 729];

// Binomial coefficients C(n, k) for n <= 12, k <= 4.
const BINOM: number[][] = [];
for (let n = 0; n <= 12; n++) {
  BINOM[n] = [];
  for (let k = 0; k <= 4; k++) {
    if (k < 0 || k > n) BINOM[n][k] = 0;
    else if (k === 0) BINOM[n][k] = 1;
    else BINOM[n][k] = BINOM[n - 1][k - 1] + BINOM[n - 1][k];
  }
}
const Cnk = (n: number, k: number): number => (n < 0 || k < 0 || k > n ? 0 : BINOM[n][k]);

/** The 10 moves that stay inside G1: U U2 U' D D2 D' R2 L2 F2 B2. */
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const P2_FACE = P2_MOVES.map((m) => (m / 3) | 0);

/** Axis of a face: U/D = 0, R/L = 1, F/B = 2. */
const axisOf = (face: number): number => (face === 0 || face === 3 ? 0 : face === 1 || face === 4 ? 1 : 2);

const ABORT = Symbol('abort');
/** Thrown to abandon one phase-2 call (caught in tryPhase2, not fatal). */
const P2_ABORT = Symbol('p2-abort');
/** Nodes one phase-2 depth level may spend: a level that holds a solution
 *  is usually far under this; a level that holds none is cut off here
 *  instead of eating the whole budget proving it. */
const P2_NODE_CAP = 20000;

// ---- coordinate codecs ----

/** Corner orientation as a base-3 number over co[0..6]. */
export function twistCoord(co: number[]): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t += co[i] * POW3[i];
  return t;
}
function decodeTwist(t: number): number[] {
  const co = new Array<number>(8);
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    co[i] = ((t / POW3[i]) | 0) % 3;
    sum += co[i];
  }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}

/** Edge orientation as a base-2 number over eo[0..10]. */
export function flipCoord(eo: number[]): number {
  let f = 0;
  for (let i = 0; i < 11; i++) f += eo[i] << i;
  return f;
}
function decodeFlip(f: number): number[] {
  const eo = new Array<number>(12);
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    eo[i] = (f >> i) & 1;
    sum += eo[i];
  }
  eo[11] = sum % 2;
  return eo;
}

/** Slice-edge positions as a combination index. The four slice edges sit at
 *  positions p0<p1<p2<p3; the index is the combinadic number of the reversed
 *  positions q_i = 11 - p_{3-i}, so the solved arrangement (slice edges at
 *  positions 8, 9, 10, 11) is coordinate 0. */
export function sliceCoord(ep: number[]): number {
  const p: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) p.push(i);
  const q0 = 11 - p[3];
  const q1 = 11 - p[2];
  const q2 = 11 - p[1];
  const q3 = 11 - p[0];
  return Cnk(q0, 1) + Cnk(q1, 2) + Cnk(q2, 3) + Cnk(q3, 4);
}
function decodeSlice(s: number): number[] {
  const q = new Array<number>(4);
  let rem = s;
  for (let k = 3; k >= 0; k--) {
    let p = k;
    while (Cnk(p + 1, k + 1) <= rem) p++;
    rem -= Cnk(p, k + 1);
    q[k] = p;
  }
  const pos = [11 - q[3], 11 - q[2], 11 - q[1], 11 - q[0]];
  const ep = new Array<number>(12);
  let slice = 0;
  let other = 0;
  for (let i = 0; i < 12; i++) {
    if (pos.includes(i)) ep[i] = 8 + slice++;
    else ep[i] = other++;
  }
  return ep;
}

/** Factorial (Lehmer) index of a permutation of 0..n-1. */
function permCoord(p: number[]): number {
  let idx = 0;
  const n = p.length;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}
function decodePerm(idx: number, n: number): number[] {
  const avail: number[] = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (idx / f) | 0;
    idx -= d * f;
    p[i] = avail.splice(d, 1)[0];
  }
  return p;
}

/** Corner permutation coordinate (8!). */
export const cpCoord = (cp: number[]): number => permCoord(cp);
const decodeCp = (c: number): number[] => decodePerm(c, 8);

/** Permutation of the eight U/D edges (ep values 0..7), in position order. */
export function epCoord(ep: number[]): number {
  const p: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] < 8) p.push(ep[i]);
  return permCoord(p);
}
function decodeEp(epIdx: number): number[] {
  const p = decodePerm(epIdx, 8);
  const ep = new Array<number>(12);
  let k = 0;
  for (let i = 0; i < 12; i++) ep[i] = i < 8 ? p[k++] : 8 + (i - 8);
  return ep;
}

/** Permutation of the four slice edges (ep values 8..11) at positions 8..11. */
export function spCoord(ep: number[]): number {
  return permCoord([ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8]);
}
function decodeSp(spIdx: number): number[] {
  const p = decodePerm(spIdx, 4);
  const ep = new Array<number>(12);
  for (let i = 0; i < 8; i++) ep[i] = i;
  for (let i = 0; i < 4; i++) ep[8 + i] = 8 + p[i];
  return ep;
}

// ---- applying a move to cubie arrays (used only while building tables) ----

function applyMoveToCp(cp: number[], m: number): number[] {
  const face = BASIC[(m / 3) | 0];
  let cur = cp;
  for (let t = 0; t <= m % 3; t++) {
    const n = new Array<number>(8);
    for (let to = 0; to < 8; to++) n[to] = cur[face.cp[to]];
    cur = n;
  }
  return cur;
}
function applyMoveToCo(co: number[], m: number): number[] {
  const face = BASIC[(m / 3) | 0];
  let cur = co;
  for (let t = 0; t <= m % 3; t++) {
    const n = new Array<number>(8);
    for (let to = 0; to < 8; to++) n[to] = (cur[face.cp[to]] + face.co[to]) % 3;
    cur = n;
  }
  return cur;
}
function applyMoveToEp(ep: number[], m: number): number[] {
  const face = BASIC[(m / 3) | 0];
  let cur = ep;
  for (let t = 0; t <= m % 3; t++) {
    const n = new Array<number>(12);
    for (let to = 0; to < 12; to++) n[to] = cur[face.ep[to]];
    cur = n;
  }
  return cur;
}
function applyMoveToEo(eo: number[], m: number): number[] {
  const face = BASIC[(m / 3) | 0];
  let cur = eo;
  for (let t = 0; t <= m % 3; t++) {
    const n = new Array<number>(12);
    for (let to = 0; to < 12; to++) n[to] = (cur[face.ep[to]] + face.eo[to]) % 2;
    cur = n;
  }
  return cur;
}

// ---- pruning tables ----

/** Breadth-first depths from coordinate 0 over the move table. */
function bfsPrune(size: number, nMoves: number, moveTable: Int32Array): Int8Array {
  const d = new Int8Array(size).fill(-1);
  d[0] = 0;
  let done = 1;
  let depth = 0;
  while (done < size) {
    depth++;
    for (let i = 0; i < size; i++) {
      if (d[i] !== depth - 1) continue;
      const base = i * nMoves;
      for (let m = 0; m < nMoves; m++) {
        const j = moveTable[base + m];
        if (d[j] === -1) {
          d[j] = depth;
          done++;
        }
      }
    }
  }
  return d;
}

/** Breadth-first depths over a pair of coordinates (index a * sizeB + b),
 *  where each coordinate moves by its own table. A pair table is a far
 *  stronger phase-1 heuristic than either coordinate alone: the distance of
 *  the pair is the true distance ignoring only the third coordinate. */
function bfsPrunePair(sizeA: number, sizeB: number, moveA: Int32Array, moveB: Int32Array, nMoves: number): Int8Array {
  const size = sizeA * sizeB;
  const d = new Int8Array(size).fill(-1);
  d[0] = 0;
  let done = 1;
  let depth = 0;
  while (done < size) {
    depth++;
    for (let idx = 0; idx < size; idx++) {
      if (d[idx] !== depth - 1) continue;
      const a = (idx / sizeB) | 0;
      const b = idx - a * sizeB;
      const baseA = a * nMoves;
      const baseB = b * nMoves;
      for (let m = 0; m < nMoves; m++) {
        const j = moveA[baseA + m] * sizeB + moveB[baseB + m];
        if (d[j] === -1) {
          d[j] = depth;
          done++;
        }
      }
    }
  }
  return d;
}

export class TwoPhaseSolver {
  private twistMove!: Int32Array;
  private flipMove!: Int32Array;
  private sliceMove!: Int32Array;
  private cpMove!: Int32Array;
  private epMove!: Int32Array;
  private spMove!: Int32Array;
  private twistPrun!: Int8Array;
  private flipPrun!: Int8Array;
  private slicePrun!: Int8Array;
  private sliceTwistPrun!: Int8Array;
  private sliceFlipPrun!: Int8Array;
  private twistFlipPrun!: Int8Array;
  private cpPrun!: Int8Array;
  private epPrun!: Int8Array;
  private spPrun!: Int8Array;

  private nodes = 0;
  private budget = 0;
  private aborted = false;
  private best: number[] = [];
  private bestLen = 99;
  private p1moves: number[] = new Array<number>(13).fill(0);
  private p2moves: number[] = new Array<number>(19).fill(0);
  private initCube: Cube = new Cube();

  /** Search statistics for tuning (read-only; never affects the answer). */
  stats = { p1Solutions: 0, p2Attempts: 0, p2Found: 0, maxD1: 0, nodesUsed: 0, p2MaxNodes: 0, p2Aborted: 0 };

  private p2nodes = 0;

  constructor() {
    this.buildTables();
  }

  private buildTables(): void {
    // Phase-1 move tables (all 18 moves).
    this.twistMove = new Int32Array(2187 * 18);
    for (let t = 0; t < 2187; t++) {
      const co = decodeTwist(t);
      for (let m = 0; m < 18; m++) this.twistMove[t * 18 + m] = twistCoord(applyMoveToCo(co, m));
    }
    this.flipMove = new Int32Array(2048 * 18);
    for (let f = 0; f < 2048; f++) {
      const eo = decodeFlip(f);
      for (let m = 0; m < 18; m++) this.flipMove[f * 18 + m] = flipCoord(applyMoveToEo(eo, m));
    }
    this.sliceMove = new Int32Array(495 * 18);
    for (let s = 0; s < 495; s++) {
      const ep = decodeSlice(s);
      for (let m = 0; m < 18; m++) this.sliceMove[s * 18 + m] = sliceCoord(applyMoveToEp(ep, m));
    }
    // Phase-2 move tables (the 10 G1 moves).
    this.cpMove = new Int32Array(40320 * 10);
    for (let c = 0; c < 40320; c++) {
      const cp = decodeCp(c);
      for (let i = 0; i < 10; i++) this.cpMove[c * 10 + i] = cpCoord(applyMoveToCp(cp, P2_MOVES[i]));
    }
    this.epMove = new Int32Array(40320 * 10);
    for (let e = 0; e < 40320; e++) {
      const ep = decodeEp(e);
      for (let i = 0; i < 10; i++) this.epMove[e * 10 + i] = epCoord(applyMoveToEp(ep, P2_MOVES[i]));
    }
    this.spMove = new Int32Array(24 * 10);
    for (let s = 0; s < 24; s++) {
      const ep = decodeSp(s);
      for (let i = 0; i < 10; i++) this.spMove[s * 10 + i] = spCoord(applyMoveToEp(ep, P2_MOVES[i]));
    }
    // Pruning tables.
    this.twistPrun = bfsPrune(2187, 18, this.twistMove);
    this.flipPrun = bfsPrune(2048, 18, this.flipMove);
    this.slicePrun = bfsPrune(495, 18, this.sliceMove);
    // Pair tables: the phase-1 heuristic is the max over all five, which
    // prunes the search far harder than the three single coordinates.
    this.sliceTwistPrun = bfsPrunePair(495, 2187, this.sliceMove, this.twistMove, 18);
    this.sliceFlipPrun = bfsPrunePair(495, 2048, this.sliceMove, this.flipMove, 18);
    this.twistFlipPrun = bfsPrunePair(2187, 2048, this.twistMove, this.flipMove, 18);
    this.cpPrun = bfsPrune(40320, 10, this.cpMove);
    this.epPrun = bfsPrune(40320, 10, this.epMove);
    this.spPrun = bfsPrune(24, 10, this.spMove);
  }

  /** Phase-1 lower bound: the max over the single and pair pruning tables. */
  private h1(t: number, fl: number, s: number): number {
    let h = this.twistPrun[t];
    if (this.flipPrun[fl] > h) h = this.flipPrun[fl];
    if (this.slicePrun[s] > h) h = this.slicePrun[s];
    const st = this.sliceTwistPrun[s * 2187 + t];
    if (st > h) h = st;
    const sf = this.sliceFlipPrun[s * 2048 + fl];
    if (sf > h) h = sf;
    const tf = this.twistFlipPrun[t * 2048 + fl];
    if (tf > h) h = tf;
    return h;
  }

  private tick(): void {
    if ((++this.nodes & 1023) === 0 && this.nodes > this.budget) {
      this.aborted = true;
      throw ABORT;
    }
  }

  /** Solves the cube; returns the move numbers of the shortest solution the
   *  node budget found, or [] when none was found in budget. */
  solve(cube: Cube, nodeBudget: number): number[] {
    this.nodes = 0;
    this.budget = nodeBudget;
    this.aborted = false;
    this.best = [];
    this.bestLen = 99;
    this.stats = { p1Solutions: 0, p2Attempts: 0, p2Found: 0, maxD1: 0, nodesUsed: 0, p2MaxNodes: 0, p2Aborted: 0 };
    this.initCube = cube.clone();
    const t = twistCoord(cube.co);
    const fl = flipCoord(cube.eo);
    const s = sliceCoord(cube.ep);
    try {
      // One depth-first pass to phase-1 depth 12 (the diameter of phase 1):
      // it dives deep first, so the first G1 states it meets are at depth
      // ~10-12 instead of the search wasting its budget proving that no
      // shorter phase-1 prefix exists.
      this.p1dfs(0, 12, t, fl, s, -1);
    } catch (e) {
      if (e !== ABORT && e !== P2_ABORT) throw e;
    }
    this.stats.nodesUsed = this.nodes;
    return this.best;
  }

  /** Depth-first phase-1 search to maxDepth moves. Every G1 state met on
   *  the way down (at any depth) is tried as a phase-1 prefix; the search
   *  also continues deeper, since a longer prefix can still give a shorter
   *  total. */
  private p1dfs(depth: number, maxDepth: number, t: number, fl: number, s: number, prevFace: number): void {
    this.tick();
    if (t === 0 && fl === 0 && s === 0) {
      this.stats.p1Solutions++;
      this.tryPhase2(depth);
      if (this.aborted) return;
    }
    const rem = maxDepth - depth;
    if (rem === 0) return;
    if (this.h1(t, fl, s) > rem) return;
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (prevFace >= 0 && axisOf(face) === axisOf(prevFace) && face < prevFace) continue;
      this.p1moves[depth] = m;
      this.p1dfs(
        depth + 1,
        maxDepth,
        this.twistMove[t * 18 + m],
        this.flipMove[fl * 18 + m],
        this.sliceMove[s * 18 + m],
        face,
      );
      if (this.aborted) return;
    }
  }

  /** A phase-1 solution of depth d1 was found: try phase 2 for a total
   *  strictly shorter than the best so far. */
  private tryPhase2(d1: number): void {
    this.stats.p2Attempts++;
    if (d1 > this.stats.maxD1) this.stats.maxD1 = d1;
    const c = this.initCube.clone().apply(this.p1moves.slice(0, d1));
    const cp = cpCoord(c.cp);
    const ep = epCoord(c.ep);
    const sp = spCoord(c.ep);
    const h2 = Math.max(this.cpPrun[cp], this.epPrun[ep], this.spPrun[sp]);
    const maxD2 = Math.min(this.bestLen - d1 - 1, 18);
    if (h2 > maxD2) return;
    // Iterative deepening on the phase-2 length: the first depth that holds
    // a solution holds the shortest one for this prefix, so the total the
    // prefix can give is its true best, not whatever a single deep search
    // happens to find first. A depth level that spends its node cap is
    // abandoned: the prefix is left for the enumeration to pass over.
    for (let d2 = h2; d2 <= maxD2; d2++) {
      this.p2nodes = 0;
      let found = false;
      try {
        found = this.p2dfs(0, d2, cp, ep, sp, -1, d1);
      } catch (e) {
        if (e === P2_ABORT) {
          this.stats.p2Aborted++;
          break;
        }
        throw e;
      }
      if (this.p2nodes > this.stats.p2MaxNodes) this.stats.p2MaxNodes = this.p2nodes;
      if (found) break;
    }
  }

  /** Depth-first phase-2 search; returns true once a solution is found. */
  private p2dfs(depth: number, maxDepth: number, cp: number, ep: number, sp: number, prevFace: number, d1: number): boolean {
    this.tick();
    if ((++this.p2nodes & 4095) === 0 && this.p2nodes > P2_NODE_CAP) throw P2_ABORT;
    if (cp === 0 && ep === 0 && sp === 0) {
      const total = d1 + depth;
      if (total < this.bestLen) {
        this.bestLen = total;
        this.best = this.p1moves.slice(0, d1).concat(this.p2moves.slice(0, depth));
        this.stats.p2Found++;
      }
      return true;
    }
    const rem = maxDepth - depth;
    if (rem === 0) return false;
    if (Math.max(this.cpPrun[cp], this.epPrun[ep], this.spPrun[sp]) > rem) return false;
    for (let i = 0; i < 10; i++) {
      const face = P2_FACE[i];
      if (face === prevFace) continue;
      if (prevFace >= 0 && axisOf(face) === axisOf(prevFace) && face < prevFace) continue;
      this.p2moves[depth] = P2_MOVES[i];
      if (this.p2dfs(depth + 1, maxDepth, this.cpMove[cp * 10 + i], this.epMove[ep * 10 + i], this.spMove[sp * 10 + i], face, d1)) return true;
      if (this.aborted) return true;
    }
    return false;
  }
}
