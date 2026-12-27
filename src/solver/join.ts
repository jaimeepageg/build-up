import {type Vec2, dot} from '../geom2d/vec';
import {type Line, intersectLines} from '../geom2d/line';
import type {HalfPlane} from '../geom2d/halfplane';
import {zoneThicknesses} from '../model/zones';
import type {WallId} from '../model/types';
import {type WallFrame, boundaryLine} from './frame';
import {bisectorCut, buttCuts, freeEndCut, mitreCut} from './cuts';
import {STRUCTURE_ZONE} from '../model/types';
import {type Flag, type SolveOptions, ZONE_COUNT, type ZoneCuts, noCut} from './types';

/** One wall's end at a two-wall join. A mirrored end measures offsets towards the other side. */
export interface JoinEnd {
  frame: WallFrame;
  uOut: Vec2;
  mirrored: boolean;
}

const FOLD_BACK_DEG = 1;
const STRAIGHT_SAME_DEG = 1;
const STRAIGHT_DIFF_DEG = 15;
/**
 * A structure butt only applies at real corners. Outside this range the secondary's faces are close
 * to parallel with the primary (shallow) or the corner region is long and thin (acute), so a butt
 * would send the primary's studs far past the corner; those corners mitre their structure instead.
 */
const BUTT_MIN_DEG = 30;
const BUTT_MAX_DEG = 150;

export function endLine(e: JoinEnd, k: number): Line {
  return boundaryLine(e.frame, k, e.mirrored);
}
/** Boundary offset along the end's effective exterior normal (unchanged by mirroring, see boundaryLine). */
function endOffset(e: JoinEnd, k: number) {
  return e.frame.offsets[k];
}
/**
 * Actual zone index for an effective zone index. Only symmetric build-ups are mirrored, and those
 * have at most two equal finishes (zones 0 and 7) around a structure centred on the location line
 * (see isSymmetric). So mirroring maps the structure onto itself and swaps the finishes; every
 * other zone is zero-thick either way.
 */
export function actualZone(e: JoinEnd, z: number): number {
  return !e.mirrored ? z : z === 0 ? ZONE_COUNT - 1 : z === ZONE_COUNT - 1 ? 0 : z;
}
export function endThickness(e: JoinEnd, z: number): number {
  return zoneThicknesses(e.frame.buildUp)[actualZone(e, z)];
}

/**
 * The degree-2 join rule, reused for T-junction through pairs and for collapse joins.
 * Returned cuts are indexed by each wall's actual zone.
 */
export function joinPair(
  endA: JoinEnd,
  endB: JoinEnd,
  node: Vec2,
  opts: SolveOptions,
  primary: WallId | null,
): {a: ZoneCuts; b: ZoneCuts; flags: Flag[]} {
  const a: ZoneCuts = Array.from({length: ZONE_COUNT}, () => noCut());
  const b: ZoneCuts = Array.from({length: ZONE_COUNT}, () => noCut());
  const flags: Flag[] = [];
  const set = (e: JoinEnd, out: ZoneCuts, z: number, h: HalfPlane) => {
    out[actualZone(e, z)] = [[h]];
  };
  const wallIds = [endA.frame.wall.id, endB.frame.wall.id];
  const theta = (Math.acos(Math.max(-1, Math.min(1, dot(endA.uOut, endB.uOut)))) * 180) / Math.PI;
  const sameBuildUp = endA.frame.wall.buildUp === endB.frame.wall.buildUp;

  if (theta < FOLD_BACK_DEG) {
    for (let z = 0; z < ZONE_COUNT; z++) {
      set(endA, a, z, freeEndCut(node, endA.uOut));
      set(endB, b, z, freeEndCut(node, endB.uOut));
    }
    flags.push({
      kind: 'fold-back',
      severity: 'error',
      at: node,
      wallIds,
      message: 'walls fold back on each other',
    });
    return {a, b, flags};
  }

  if (180 - theta < (sameBuildUp ? STRAIGHT_SAME_DEG : STRAIGHT_DIFF_DEG)) {
    for (let z = 0; z < ZONE_COUNT; z++) {
      set(endA, a, z, bisectorCut(node, endA.uOut, endB.uOut, endA.uOut));
      set(endB, b, z, bisectorCut(node, endA.uOut, endB.uOut, endB.uOut));
    }
    // Boundaries 5 and 6 are the faces of the airtight zone.
    if (
      !sameBuildUp &&
      (Math.abs(endOffset(endA, 5) - endOffset(endB, 5)) > 0.5 ||
        Math.abs(endOffset(endA, 6) - endOffset(endB, 6)) > 0.5)
    ) {
      flags.push({
        kind: 'airtight-step',
        severity: 'info',
        at: node,
        wallIds,
        message: 'airtight layer steps here, not continuous',
      });
    }
    return {a, b, flags};
  }

  // Corner: corners[k] is where both walls' boundary k meet. Shared points keep neighbouring zones consistent.
  const corners: Vec2[] = [];
  for (let k = 0; k <= ZONE_COUNT; k++) {
    const p = intersectLines(endLine(endA, k), endLine(endB, k));
    if (!p) {
      throw new Error('corner boundary lines are parallel'); // excluded by the straight test above
    }
    corners.push(p);
  }
  for (let z = 0; z < ZONE_COUNT; z++) {
    if (endThickness(endA, z) === 0 && endThickness(endB, z) === 0) {
      continue;
    }
    const butt =
      z === STRUCTURE_ZONE &&
      opts.structureJoint !== 'mitre' &&
      primary !== null &&
      theta >= BUTT_MIN_DEG &&
      theta <= BUTT_MAX_DEG &&
      endThickness(endA, z) > 0 &&
      endThickness(endB, z) > 0;
    if (butt) {
      const aIsPrimary = primary === endA.frame.wall.id;
      const cuts = aIsPrimary ? buttCuts(endA, endB, z) : buttCuts(endB, endA, z);
      set(endA, a, z, aIsPrimary ? cuts.primary : cuts.secondary);
      set(endB, b, z, aIsPrimary ? cuts.secondary : cuts.primary);
    } else {
      set(endA, a, z, mitreCut(corners[z], corners[z + 1], endA.uOut));
      set(endB, b, z, mitreCut(corners[z], corners[z + 1], endB.uOut));
    }
  }
  return {a, b, flags};
}
