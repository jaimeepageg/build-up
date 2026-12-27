import {LEN_EPS} from '../geom2d/polygon';
import {type Vec2, dist, v} from '../geom2d/vec';
import type {NodeId, Plan, WallId} from '../model/types';
import {MIN_WALL_LEN} from '../solver/frame';
import {projectOnWall} from './hit';

export interface SnapOpts {
  /** Grid spacing in mm, or null when the grid is off. */
  grid: number | null;
  tolMm: number;
  /** The draw origin; when set, the angle snap applies. */
  from?: Vec2;
  excludeNodes?: Set<NodeId>;
  excludeWalls?: Set<WallId>;
}

export interface SnapResult {
  p: Vec2;
  kind: 'node' | 'wall' | 'angle' | 'grid' | 'none';
  nodeId?: NodeId;
  wallId?: WallId;
}

const ANGLE_STEP_DEG = 15;
const STEPS_PER_QUARTER = 90 / ANGLE_STEP_DEG;

/** Snap p, in priority order: node, wall span, angle from `from`, grid, none. */
export function snapPoint(plan: Plan, p: Vec2, opts: SnapOpts): SnapResult {
  const target = nodeOrWall(plan, p, opts.tolMm, opts);
  if (target) {
    return target;
  }
  let q: SnapResult = {p, kind: 'none'};
  if (opts.from && dist(p, opts.from) > LEN_EPS) {
    q = {p: angleSnap(p, opts.from, opts.grid), kind: 'angle'};
  } else if (opts.grid) {
    q = {p: v(roundTo(p.x, opts.grid), roundTo(p.y, opts.grid)), kind: 'grid'};
  }
  // An angle or grid point can land on a node or span the cursor was not near; join it rather
  // than leave two nodes in one place.
  return nodeOrWall(plan, q.p, MIN_WALL_LEN, opts) ?? q;
}

function nodeOrWall(plan: Plan, p: Vec2, tol: number, opts: SnapOpts): SnapResult | null {
  let best: SnapResult | null = null;
  let bestD = tol;
  for (const n of plan.nodes.values()) {
    const d = dist(p, n);
    if (d <= bestD && !opts.excludeNodes?.has(n.id)) {
      best = {p: v(n.x, n.y), kind: 'node', nodeId: n.id};
      bestD = d;
    }
  }
  if (best) {
    return best;
  }
  for (const w of plan.walls.values()) {
    if (opts.excludeWalls?.has(w.id)) {
      continue;
    }
    const pr = projectOnWall(plan, w, p);
    if (pr.d <= bestD && pr.t > 0 && pr.t < 1) {
      best = {p: pr.q, kind: 'wall', wallId: w.id};
      bestD = pr.d;
    }
  }
  return best;
}

function angleSnap(p: Vec2, from: Vec2, grid: number | null): Vec2 {
  const dx = p.x - from.x;
  const dy = p.y - from.y;
  const steps = Math.round((Math.atan2(dy, dx) * 180) / Math.PI / ANGLE_STEP_DEG);
  const k = ((steps % (4 * STEPS_PER_QUARTER)) + 4 * STEPS_PER_QUARTER) % (4 * STEPS_PER_QUARTER);
  // Build the direction within the first quadrant, then turn it by whole quarter turns, so the
  // axis directions are exactly (±1, 0) and (0, ±1) with no cos(π/2) noise.
  const a = ((k % STEPS_PER_QUARTER) * ANGLE_STEP_DEG * Math.PI) / 180;
  let c = Math.cos(a);
  let s = Math.sin(a);
  for (let q = 0; q < Math.floor(k / STEPS_PER_QUARTER); q++) {
    [c, s] = [-s, c];
  }
  const l = Math.hypot(dx, dy);
  const lr = grid ? roundTo(l, grid) : l;
  return v(from.x + c * lr, from.y + s * lr);
}

function roundTo(x: number, step: number): number {
  return Math.round(x / step) * step;
}
