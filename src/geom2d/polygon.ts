import {type Vec2, cross, sub, add, scale} from './vec';
import {clipConvex, halfPlaneFacing} from './halfplane';
import {lineThrough} from './line';

/** Pieces smaller than this (mm²) are treated as empty. Membranes are 2 mm thick, so keep it small. */
export const AREA_EPS = 0.01;
/** Geometric degeneracy tolerance in mm. */
export const LEN_EPS = 1e-6;

/** Signed area; positive for counter-clockwise polygons. */
export function area(poly: Vec2[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    s += cross(poly[i], poly[(i + 1) % poly.length]);
  }
  return s / 2;
}

export function ensureCcw(poly: Vec2[]): Vec2[] {
  return area(poly) < 0 ? [...poly].reverse() : poly;
}

export function isConvex(poly: Vec2[], eps = 1e-6): boolean {
  if (poly.length < 3) {
    return false;
  }
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const c = poly[(i + 2) % poly.length];
    const z = cross(sub(b, a), sub(c, b));
    if (Math.abs(z) <= eps) {
      continue;
    }
    const s = Math.sign(z);
    if (sign === 0) {
      sign = s;
    } else if (s !== sign) {
      return false;
    }
  }
  return sign !== 0;
}

/** Intersection of two convex polygons: a clipped by every edge of b. */
export function convexIntersection(a: Vec2[], b: Vec2[]): Vec2[] {
  const bb = ensureCcw(b);
  let out = a;
  for (let i = 0; i < bb.length && out.length; i++) {
    const p = bb[i];
    const q = bb[(i + 1) % bb.length];
    // Interior of a CCW polygon is to the left of each edge.
    const l = lineThrough(p, q);
    out = clipConvex(out, halfPlaneFacing(l, {x: -l.d.y, y: l.d.x}));
  }
  return out;
}

export function aabb(poly: Vec2[]): {minX: number; minY: number; maxX: number; maxY: number} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    if (p.x < minX) {
      minX = p.x;
    }
    if (p.y < minY) {
      minY = p.y;
    }
    if (p.x > maxX) {
      maxX = p.x;
    }
    if (p.y > maxY) {
      maxY = p.y;
    }
  }
  return {minX, minY, maxX, maxY};
}

/** Proper intersection point of two segments; null if they don't cross or only touch at endpoints. */
export function segmentsIntersect(p1: Vec2, p2: Vec2, q1: Vec2, q2: Vec2): Vec2 | null {
  const r = sub(p2, p1);
  const s = sub(q2, q1);
  const den = cross(r, s);
  if (Math.abs(den) < 1e-9) {
    return null;
  }
  const qp = sub(q1, p1);
  const t = cross(qp, s) / den;
  const u = cross(qp, r) / den;
  const tolT = 1e-6 / Math.hypot(r.x, r.y);
  const tolU = 1e-6 / Math.hypot(s.x, s.y);
  if (t <= tolT || t >= 1 - tolT || u <= tolU || u >= 1 - tolU) {
    return null;
  }
  return add(p1, scale(r, t));
}
