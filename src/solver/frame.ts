import { Vec2, add, len, norm, perpLeft, perpRight, scale, sub } from '../geom2d/vec';
import { Line } from '../geom2d/line';
import { getBuildUp } from '../model/buildups';
import { nodePos } from '../model/plan';
import { zoneOffsets } from '../model/zones';
import { BuildUp, NodeId, Plan, Wall, WallId } from '../model/types';
import { extRightOfOutgoing } from '../model/edit';

export { extRightOfOutgoing };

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
  if (!wall) throw new Error(`unknown wall: ${wallId}`);
  const a = nodePos(plan, wall.a), b = nodePos(plan, wall.b);
  const L = len(sub(b, a));
  if (L < MIN_WALL_LEN) return null;
  const u = norm(sub(b, a));
  const buildUp = getBuildUp(wall.buildUp);
  return { wall, a, b, u, nExt: wall.flip ? perpLeft(u) : perpRight(u), len: L, offsets: zoneOffsets(buildUp), buildUp };
}

/**
 * Boundary k as an infinite line. Mirroring reindexes the boundaries (k → 8−k), which is how a
 * symmetric wall is made to agree with a neighbour whose exterior is on the other side.
 */
export function boundaryLine(f: WallFrame, k: number, mirrored = false): Line {
  const o = f.offsets[mirrored ? 8 - k : k];
  return { p: add(f.a, scale(f.nExt, o)), d: f.u };
}

/** Unit direction from the node into the wall's body. */
export const outgoing = (f: WallFrame, nodeId: NodeId): Vec2 => (nodeId === f.wall.a ? f.u : scale(f.u, -1));

/** Both walls put their exterior on the same side at this node. */
export const sidesAgree = (wA: Wall, wB: Wall, nodeId: NodeId): boolean =>
  extRightOfOutgoing(wA, nodeId) !== extRightOfOutgoing(wB, nodeId);
