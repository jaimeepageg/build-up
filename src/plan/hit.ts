import {LEN_EPS} from '../geom2d/polygon';
import {type Vec2, add, dist, dot, len, norm, scale, sub} from '../geom2d/vec';
import {nodePos} from '../model/plan';
import type {NodeId, Plan, Wall, WallId} from '../model/types';
import type {Solution} from '../solver/types';

export type Hit = {kind: 'node'; id: NodeId} | {kind: 'wall'; id: WallId; t: number} | null;

export interface WallProjection {
  /** Position along a→b, 0 at a and 1 at b, not clamped. */
  t: number;
  /** The nearest point of the location segment. */
  q: Vec2;
  /** Distance from the point to the location segment. */
  d: number;
}

/** Project p onto a wall's location segment. */
export function projectOnWall(plan: Plan, wall: Wall, p: Vec2): WallProjection {
  const a = nodePos(plan, wall.a);
  const ab = sub(nodePos(plan, wall.b), a);
  const l = len(ab);
  if (l < LEN_EPS) {
    return {t: 0, q: a, d: dist(p, a)};
  }
  // Unit direction times a scalar keeps axis-aligned projections exact.
  const dir = norm(ab);
  const s = dot(sub(p, a), dir);
  const q = add(a, scale(dir, Math.min(Math.max(s, 0), l)));
  return {t: s / l, q, d: dist(p, q)};
}

/**
 * What is under p: the nearest node within tolMm, else the nearest wall location line, else (given
 * a solution) the wall whose drawn layer contains p.
 */
export function hitTest(plan: Plan, p: Vec2, tolMm: number, sol?: Solution): Hit {
  let best: Hit = null;
  let bestD = tolMm;
  for (const n of plan.nodes.values()) {
    const d = dist(p, n);
    if (d <= bestD) {
      best = {kind: 'node', id: n.id};
      bestD = d;
    }
  }
  if (best) {
    return best;
  }
  for (const w of plan.walls.values()) {
    const pr = projectOnWall(plan, w, p);
    if (pr.d <= bestD) {
      best = {kind: 'wall', id: w.id, t: Math.min(Math.max(pr.t, 0), 1)};
      bestD = pr.d;
    }
  }
  if (best || !sol) {
    return best;
  }
  for (const ws of sol.walls.values()) {
    const w = plan.walls.get(ws.wallId);
    if (w && ws.zones.some(pieces => pieces.some(piece => insideConvex(piece, p)))) {
      return {kind: 'wall', id: w.id, t: Math.min(Math.max(projectOnWall(plan, w, p).t, 0), 1)};
    }
  }
  return null;
}

/** Inside or on a counter-clockwise convex polygon: on the left of, or on, every edge. */
function insideConvex(poly: Vec2[], p: Vec2): boolean {
  return poly.every((a, i) => {
    const b = poly[(i + 1) % poly.length];
    return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= 0;
  });
}
