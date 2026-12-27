import { Vec2, dot } from '../geom2d/vec';
import { Line, intersectLines } from '../geom2d/line';
import { zoneThicknesses } from '../model/zones';
import { WallId } from '../model/types';
import { WallFrame, boundaryLine } from './frame';
import { bisectorCut, freeEndCut, mitreCut } from './cuts';
import { Flag, SolveOptions, ZONE_COUNT, ZoneCuts, noCut } from './types';

/** One wall's end at a two-wall join. Mirrored walls see their zones in reverse order. */
export interface JoinEnd {
  frame: WallFrame;
  uOut: Vec2;
  mirrored: boolean;
}

const FOLD_BACK_DEG = 1;
const STRAIGHT_SAME_DEG = 1;
const STRAIGHT_DIFF_DEG = 15;

export const endLine = (e: JoinEnd, k: number): Line => boundaryLine(e.frame, k, e.mirrored);
/** Effective boundary offset (along the effective exterior normal) in the end's own frame. */
const endOffset = (e: JoinEnd, k: number) => (e.mirrored ? -e.frame.offsets[8 - k] : e.frame.offsets[k]);
/** Actual zone index for an effective zone index. */
export const actualZone = (e: JoinEnd, z: number) => (e.mirrored ? ZONE_COUNT - 1 - z : z);
export const endThickness = (e: JoinEnd, z: number) => zoneThicknesses(e.frame.buildUp)[actualZone(e, z)];

/**
 * The degree-2 join rule (spec §6.5), reused for T-junction through pairs and for collapse joins.
 * Returned cuts are indexed by each wall's actual zone.
 */
export function joinPair(
  A: JoinEnd, B: JoinEnd, node: Vec2, opts: SolveOptions, primary: WallId | null,
): { a: ZoneCuts; b: ZoneCuts; flags: Flag[] } {
  const a: ZoneCuts = Array.from({ length: ZONE_COUNT }, noCut);
  const b: ZoneCuts = Array.from({ length: ZONE_COUNT }, noCut);
  const flags: Flag[] = [];
  const set = (e: JoinEnd, out: ZoneCuts, z: number, h: ReturnType<typeof freeEndCut>) => {
    out[actualZone(e, z)] = [[h]];
  };
  const wallIds = [A.frame.wall.id, B.frame.wall.id];
  const theta = (Math.acos(Math.max(-1, Math.min(1, dot(A.uOut, B.uOut)))) * 180) / Math.PI;
  const same = A.frame.wall.buildUp === B.frame.wall.buildUp;

  if (theta < FOLD_BACK_DEG) {
    for (let z = 0; z < ZONE_COUNT; z++) {
      set(A, a, z, freeEndCut(node, A.uOut));
      set(B, b, z, freeEndCut(node, B.uOut));
    }
    flags.push({ kind: 'fold-back', severity: 'error', at: node, wallIds, message: 'walls fold back on each other' });
    return { a, b, flags };
  }

  if (180 - theta < (same ? STRAIGHT_SAME_DEG : STRAIGHT_DIFF_DEG)) {
    for (let z = 0; z < ZONE_COUNT; z++) {
      set(A, a, z, bisectorCut(node, A.uOut, B.uOut, A.uOut));
      set(B, b, z, bisectorCut(node, A.uOut, B.uOut, B.uOut));
    }
    if (!same && (Math.abs(endOffset(A, 5) - endOffset(B, 5)) > 0.5 || Math.abs(endOffset(A, 6) - endOffset(B, 6)) > 0.5)) {
      flags.push({ kind: 'airtight-step', severity: 'info', at: node, wallIds, message: 'airtight layer steps here, not continuous' });
    }
    return { a, b, flags };
  }

  // Corner: P[k] is where both walls' boundary k meet. Shared points keep neighbouring zones consistent.
  const P: Vec2[] = [];
  for (let k = 0; k <= ZONE_COUNT; k++) {
    const p = intersectLines(endLine(A, k), endLine(B, k));
    if (!p) throw new Error('corner boundary lines are parallel'); // excluded by the straight test above
    P.push(p);
  }
  for (let z = 0; z < ZONE_COUNT; z++) {
    if (endThickness(A, z) === 0 && endThickness(B, z) === 0) continue;
    set(A, a, z, mitreCut(P[z], P[z + 1], A.uOut));
    set(B, b, z, mitreCut(P[z], P[z + 1], B.uOut));
  }
  void opts; void primary; // structure butt joints arrive in Task 6
  return { a, b, flags };
}
