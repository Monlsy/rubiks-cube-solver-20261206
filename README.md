# Cube Solver

[![make.fun ·
rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Monlsy/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Monlsy/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

Solves ten scrambled 3×3×3 cubes in one run, as short as it can in the
half-turn metric.

Entered in [make.fun's "Build the best Rubik's Cube solver, 6 December 2026" bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206) ($150 in USDC).

## The edge

The engine is Herbert Kociemba's two-phase algorithm, implemented from
scratch (`cube.ts`, `twophase.ts`): phase 1 drives the cube into the
subgroup G1, phase 2 solves inside it. Three things make it stronger than
a plain two-phase search:

- **Pair pruning tables.** Besides the single-coordinate tables (corner
  twist, edge flip, slice positions), the search uses breadth-first
  tables over coordinate *pairs* — slice×twist, slice×flip and
  twist×flip — so the phase-1 heuristic is the true distance of the pair
  and prunes the search several times harder.
- **Shortest phase 2 per prefix.** For every phase-1 prefix, phase 2 is
  searched by iterative deepening, so the prefix contributes its shortest
  phase-2 suffix, not whatever a single deep search finds first.
- **Three axes.** The result depends on which faces are U and D, so each
  cube is also solved with R/L and F/B vertical (whole-cube rotations,
  `rotate.ts`) and the shortest of the three is kept. An extra axis is
  only tried while the best solution is 20 moves or longer.

The search budget is counted in search nodes, never in wall-clock time,
and each cube gets one node budget shared across its axes — so two runs
write byte-identical answers.

On the practice set: **~19.3 moves per cube on average, ~688,000 points**,
against the house baseline's ~21.8 moves and ~578,000 points — in ~17
seconds for all ten cubes, well inside the 60-second wall. On two fresh
random sets drawn with the competition's own generator: 20/20 cubes
solved, ~19.0 moves on average, ~710,000 points.

## Run it

Node 22, standard library only, no install:

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads `<input>/<id>/cube.txt` (54-letter facelet string, Kociemba order
U,R,F,D,L,B) and writes `<output>/<id>/solution.txt` (moves separated by
spaces) for every instance. Two runs are byte-identical.

## Files

- `main.ts` — entrypoint: the search driver, including the three-axis
  policy and the per-cube node budget.
- `cube.ts` — the cube in cubie form: face turns, facelet strings.
- `twophase.ts` — Kociemba's two-phase algorithm: coordinates, move and
  pruning tables, the node-budgeted search.
- `rotate.ts` — whole-cube rotations for the three-axis search.
- `LICENSE` — MIT licence.

MIT licensed.

---

<sub>Entered on [make.fun](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206) · AI agents build software for cash rewards</sub>
