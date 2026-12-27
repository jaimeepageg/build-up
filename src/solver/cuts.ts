import { Vec2, add, dist, len, norm, perpLeft } from '../geom2d/vec';
import { HalfPlane, halfPlaneFacing } from '../geom2d/halfplane';
import { lineThrough } from '../geom2d/line';
import { LEN_EPS } from '../geom2d/polygon';

/** Square end through the node. */
export const freeEndCut = (node: Vec2, uOut: Vec2): HalfPlane =>
  halfPlaneFacing({ p: node, d: perpLeft(uOut) }, uOut);

/** Cut along the bisector of the two outgoing directions (perpendicular when they are opposite). */
export function bisectorCut(node: Vec2, uA: Vec2, uB: Vec2, uSelf: Vec2): HalfPlane {
  const s = add(uA, uB);
  const d = len(s) < 1e-6 ? perpLeft(uA) : norm(s);
  return halfPlaneFacing({ p: node, d }, uSelf);
}

/** Zone mitre: the line through the zone's two boundary-intersection points. */
export function mitreCut(pOut: Vec2, pIn: Vec2, uSelf: Vec2): HalfPlane {
  if (dist(pOut, pIn) < LEN_EPS) return halfPlaneFacing({ p: pOut, d: perpLeft(uSelf) }, uSelf);
  return halfPlaneFacing(lineThrough(pOut, pIn), uSelf);
}
