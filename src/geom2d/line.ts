import {type Vec2, add, cross, norm, scale, sub} from './vec';

/** An infinite line through p with unit direction d. */
export interface Line {
  p: Vec2;
  d: Vec2;
}

export const PARALLEL_EPS = 1e-9;

export function intersectLines(a: Line, b: Line): Vec2 | null {
  const den = cross(a.d, b.d);
  if (Math.abs(den) < PARALLEL_EPS) {
    return null;
  }
  const t = cross(sub(b.p, a.p), b.d) / den;
  return add(a.p, scale(a.d, t));
}

export function lineThrough(p: Vec2, q: Vec2): Line {
  return {p, d: norm(sub(q, p))};
}
