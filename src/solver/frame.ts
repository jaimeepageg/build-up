import {type Vec2, add, len, norm, perpLeft, perpRight, scale, sub} from '../geom2d/vec';
import type {Line} from '../geom2d/line';
import {getBuildUp} from '../model/buildups';
import {nodePos} from '../model/plan';
import {zoneOffsets} from '../model/zones';
import type {BuildUp, NodeId, Plan, Wall, WallId} from '../model/types';
import {extRightOfOutgoing} from '../model/edit';

export {extRightOfOutgoing};

/** Walls shorter than this (mm) are treated as collapsed: their direction is undefined. */
export const MIN_WALL_LEN = 1;

export interface WallFrame {
  wall: Wall;
  a: Vec2;
  b: Vec2;
  /** Unit direction a→b. */
  u: Vec2;
  /** Unit normal pointing to the exterior side. */
  nExt: Vec2;
  len: number;
  /** 9 zone-boundary offsets along nExt. */
  offsets: number[];
  buildUp: BuildUp;
}

export function wallFrame(plan: Plan, wallId: WallId): WallFrame | null {
  const wall = plan.walls.get(wallId);
  if (!wall) {
    throw new Error(`unknown wall: ${wallId}`);
  }
  const a = nodePos(plan, wall.a);
  const b = nodePos(plan, wall.b);
  const L = len(sub(b, a));
  if (L < MIN_WALL_LEN) {
    return null;
  }
  const u = norm(sub(b, a));
  const buildUp = getBuildUp(wall.buildUp);
  return {
    wall,
    a,
    b,
    u,
    nExt: wall.flip ? perpLeft(u) : perpRight(u),
    len: L,
    offsets: zoneOffsets(buildUp),
    buildUp,
  };
}

/**
 * Boundary k as an infinite line. Mirroring is only used for symmetric build-ups (partitions): it
 * keeps the same offsets but measures them towards the other side, so the wall agrees with a
 * neighbour whose exterior is on that side. (A plain k → 8−k reindex would be wrong: zero-thick
 * zones sit at the structure faces, so it would move the structure into the sheathing slot.)
 */
export function boundaryLine(f: WallFrame, k: number, mirrored = false): Line {
  return {p: add(f.a, scale(f.nExt, mirrored ? -f.offsets[k] : f.offsets[k])), d: f.u};
}

/** The exterior normal as the solver sees it: flipped for a mirrored (symmetric) wall. */
export const effectiveNormal = (f: WallFrame, mirrored: boolean): Vec2 =>
  mirrored ? scale(f.nExt, -1) : f.nExt;

/** Unit direction from the node into the wall's body. */
export const outgoing = (f: WallFrame, nodeId: NodeId): Vec2 =>
  nodeId === f.wall.a ? f.u : scale(f.u, -1);

/** Both walls put their exterior on the same side at this node. */
export const sidesAgree = (wA: Wall, wB: Wall, nodeId: NodeId): boolean =>
  extRightOfOutgoing(wA, nodeId) !== extRightOfOutgoing(wB, nodeId);
