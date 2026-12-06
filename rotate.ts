// Whole-cube rotations, for solving a cube with a different pair of faces
// vertical. The two-phase algorithm's result depends on which faces are
// U and D, so trying the three axes and keeping the shortest solution
// usually beats any one axis alone.
//
// A rotation is a 3x3 signed permutation matrix on (x, y, z) with x = right,
// y = up, z = front. The facelet at 3D position p moves to M(p); the string
// is then re-expressed in the standard frame by renaming each colour to
// the face position its centre moved to, so the result parses as an
// ordinary cube. A move of the rotated cube on face F is a move of the
// original cube on face M^-1(F), same power.

import { FACES } from './cube.ts';

type Vec = [number, number, number];
type Mat = (v: Vec) => Vec;

const key = (v: Vec): string => v.join(',');

// Facelet index -> 3D position and face normal, from the kit's net
// (row-major as seen from outside, U up for the side faces, F at the
// bottom of U and at the top of D). A facelet is a (position, normal) pair:
// three facelets share one corner position, one per face.
const POS: Vec[] = [];
const NORMAL: Vec[] = [];
{
  const pushFace = (normal: Vec, cells: Vec[]) => {
    for (const p of cells) {
      POS.push(p);
      NORMAL.push(normal);
    }
  };
  // U (y=+1): rows z=-1,0,+1; cols x=-1,0,+1.
  pushFace([0, 1, 0], [-1, 0, 1].flatMap((z) => [-1, 0, 1].map((x) => [x, 1, z] as Vec)));
  // R (x=+1): rows y=+1,0,-1; cols z=+1,0,-1.
  pushFace([1, 0, 0], [1, 0, -1].flatMap((y) => [1, 0, -1].map((z) => [1, y, z] as Vec)));
  // F (z=+1): rows y=+1,0,-1; cols x=-1,0,+1.
  pushFace([0, 0, 1], [1, 0, -1].flatMap((y) => [-1, 0, 1].map((x) => [x, y, 1] as Vec)));
  // D (y=-1): rows z=+1,0,-1; cols x=-1,0,+1.
  pushFace([0, -1, 0], [1, 0, -1].flatMap((z) => [-1, 0, 1].map((x) => [x, -1, z] as Vec)));
  // L (x=-1): rows y=+1,0,-1; cols z=-1,0,+1.
  pushFace([-1, 0, 0], [1, 0, -1].flatMap((y) => [-1, 0, 1].map((z) => [-1, y, z] as Vec)));
  // B (z=-1): rows y=+1,0,-1; cols x=+1,0,-1.
  pushFace([0, 0, -1], [1, 0, -1].flatMap((y) => [1, 0, -1].map((x) => [x, y, -1] as Vec)));
}
const INDEX_OF = new Map<string, number>();
POS.forEach((p, i) => INDEX_OF.set(key(p) + '|' + key(NORMAL[i]), i));

/** Face normals, in FACES order U R F D L B. */
const NORMALS: Vec[] = [
  [0, 1, 0],
  [1, 0, 0],
  [0, 0, 1],
  [0, -1, 0],
  [-1, 0, 0],
  [0, 0, -1],
];
const FACE_OF_NORMAL = new Map<string, number>();
NORMALS.forEach((n, i) => FACE_OF_NORMAL.set(key(n), i));

/** The colour relabelling of a rotation: each face's colour is renamed to
 *  the face position its centre moves to. */
function colorRelabel(m: Mat): (c: string) => string {
  const map = new Map<string, string>();
  NORMALS.forEach((n, i) => {
    const dest = FACE_OF_NORMAL.get(key(m(n))) as number;
    map.set(FACES[i], FACES[dest]);
  });
  return (c: string): string => map.get(c) as string;
}

/**
 * The facelet string of the cube rotated by `m`, re-expressed in the
 * standard frame: positions are permuted by the rotation and colours are
 * relabelled by it, so the string names the same puzzle state with a
 * different pair of faces vertical. The result parses with fromFacelets.
 */
export function rotateFacelets(s: string, m: Mat): string {
  const relabel = colorRelabel(m);
  const out = new Array<string>(54);
  for (let i = 0; i < 54; i++) {
    const j = INDEX_OF.get(key(m(POS[i])) + '|' + key(m(NORMAL[i]))) as number;
    out[j] = relabel(s[i]);
  }
  return out.join('');
}

/**
 * Maps a move of the rotated cube back to a move of the original cube: a
 * move on face F of the rotated cube is a move on face M^-1(F) of the
 * original, same power. `minv` is the inverse rotation.
 */
export function unrotateMoves(moves: number[], minv: Mat): number[] {
  return moves.map((m) => {
    const face = (m / 3) | 0;
    const origFace = FACE_OF_NORMAL.get(key(minv(NORMALS[face]))) as number;
    return origFace * 3 + (m % 3);
  });
}

/** Rotation taking R to U (about the F axis): (x, y, z) -> (-y, x, z). */
export const ROT_R_TO_U: Mat = ([x, y, z]) => [-y, x, z];
export const ROT_R_TO_U_INV: Mat = ([x, y, z]) => [y, -x, z];
/** Rotation taking F to U (about the R axis): (x, y, z) -> (x, z, -y). */
export const ROT_F_TO_U: Mat = ([x, y, z]) => [x, z, -y];
export const ROT_F_TO_U_INV: Mat = ([x, y, z]) => [x, -z, y];

/** The three axes to try, in order: U/D vertical, then R/L, then F/B. */
export const AXES: { name: string; rot: Mat; inv: Mat }[] = [
  { name: 'U', rot: ([x, y, z]: Vec): Vec => [x, y, z], inv: ([x, y, z]: Vec): Vec => [x, y, z] },
  { name: 'R', rot: ROT_R_TO_U, inv: ROT_R_TO_U_INV },
  { name: 'F', rot: ROT_F_TO_U, inv: ROT_F_TO_U_INV },
];
