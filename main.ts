// Entry point: solves every cube of a set in one run.
//
// Reads <input>/<id>/cube.txt (a 54-letter facelet string) and writes
// <output>/<id>/solution.txt (moves separated by spaces) for every instance.
//
// Each cube is solved with Herbert Kociemba's two-phase algorithm, and the
// search is tried on up to three axes (U/D, then R/L, then F/B vertical):
// the algorithm's result depends on the vertical axis, so another axis
// often finds a shorter solution. An axis is only tried while the best
// solution so far is 20 moves or longer.
//
// The search budget is counted in search nodes, never in wall-clock time,
// so two runs of the program write byte-identical answers. Each cube gets
// one node budget shared across its axes, which bounds the whole run.
//
// Local run on the practice set:
//   mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.ts';
import { AXES, rotateFacelets, unrotateMoves } from './rotate.ts';
import { TwoPhaseSolver } from './twophase.ts';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** Search nodes one cube may spend, across all its axes. The whole set of
 *  10 cubes shares one 60-second wall budget; this keeps a run near a
 *  third of it. */
const NODES_PER_CUBE = 30000000;
/** Search nodes one axis may spend. */
const NODES_PER_AXIS = 30000000;
/** Try another axis while the best solution so far is this long or longer. */
const AXIS_TRIGGER = 20;

const solver = new TwoPhaseSolver();

for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(facelets);
  let moves: number[] = [];
  if (cube !== null) {
    let remaining = NODES_PER_CUBE;
    for (const ax of AXES) {
      if (moves.length > 0 && moves.length < AXIS_TRIGGER) break;
      if (remaining <= 0) break;
      const target =
        ax.name === 'U' ? cube : Cube.fromFacelets(rotateFacelets(cube.toFacelets(), ax.rot));
      if (target === null) continue;
      const sol = solver.solve(target, Math.min(remaining, NODES_PER_AXIS));
      remaining -= solver.stats.nodesUsed;
      if (sol.length === 0) continue;
      const mapped = ax.name === 'U' ? sol : unrotateMoves(sol, ax.inv);
      if (moves.length === 0 || mapped.length < moves.length) moves = mapped;
    }
    if (moves.length === 0) {
      // Safety net: a solution must exist (phase 1 <= 12 moves, phase 2
      // <= 18); retry the plain axis once with a fresh budget.
      moves = solver.solve(cube, NODES_PER_AXIS);
    }
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
